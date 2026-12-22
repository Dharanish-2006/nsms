"""Receiving gateway data.

One call to `ingest()` handles one HTTP request from a gateway:

  1. validate each reading (bad ones are rejected individually, the rest are kept)
  2. per machine, in time order and under a row lock:
       - keep a thinned raw sample (for trend charts)
       - update the live MachineState (power, run/stop, runtime, energy...)
       - fold the sample into the consolidated HourlyReport
       - re-evaluate alerts
  3. return what changed so the caller can push it to dashboards AFTER the commit

Samples older than a machine's newest applied sample (late or duplicate deliveries)
never change live state or reports, which makes retries by the gateway safe.
"""

import math
from collections import defaultdict
from dataclasses import dataclass, field
from datetime import timedelta

from django.conf import settings
from django.db import transaction
from django.utils import timezone
from django.utils.text import slugify
from rest_framework import serializers

from apps.alerts.engine import evaluate_machine
from apps.common.errors import ApiError, first_message
from apps.common.timeutil import from_ms, local_hour_start, parse_timestamp, shift_date
from apps.plants.models import Gateway, Machine

from . import metrics
from .models import HourlyReport, MachineState, Reading


class FiniteFloat(serializers.FloatField):
    def to_internal_value(self, data):
        value = super().to_internal_value(data)
        if not math.isfinite(value):
            self.fail("invalid")
        return value


class TimestampField(serializers.Field):
    def to_internal_value(self, data):
        try:
            return parse_timestamp(data)
        except (ValueError, OverflowError, OSError) as exc:
            raise serializers.ValidationError(str(exc)) from None


class ReadingSerializer(serializers.Serializer):
    meterId = serializers.CharField(max_length=32)
    ts = TimestampField(required=False)
    kw = FiniteFloat(min_value=-5000, max_value=5000)
    pf = FiniteFloat(required=False, allow_null=True)
    kva = FiniteFloat(required=False, allow_null=True, min_value=0, max_value=10000)
    kvar = FiniteFloat(required=False, allow_null=True, min_value=-10000, max_value=10000)
    current = FiniteFloat(required=False, allow_null=True, min_value=0, max_value=10000)
    voltage = FiniteFloat(required=False, allow_null=True, min_value=0, max_value=1500)
    frequency = FiniteFloat(required=False, allow_null=True, min_value=0, max_value=100)
    kwh = FiniteFloat(required=False, allow_null=True, min_value=0, max_value=1e9)
    kvarh = FiniteFloat(required=False, allow_null=True, min_value=0, max_value=1e9)
    kvah = FiniteFloat(required=False, allow_null=True, min_value=0, max_value=1e9)
    # The meter's own maximum active-power demand (kW), when the gateway reads it.
    maxDemandKw = FiniteFloat(required=False, allow_null=True, min_value=0, max_value=10000)
    # The meter's own maximum apparent-power demand (kVA), from register 30072.
    maxDemandKva = FiniteFloat(required=False, allow_null=True, min_value=0, max_value=10000)
    on = serializers.BooleanField(required=False, allow_null=True)

    def validate_pf(self, value):
        if value is None:
            return None
        value = abs(value)
        if value > 1.0001:
            raise serializers.ValidationError("Power factor must be between 0 and 1.")
        return min(value, 1.0)


@dataclass
class Sample:
    meter_id: str
    ts: object
    kw: float
    pf: float | None
    kva: float
    kvar: float
    current: float
    voltage: float | None
    frequency: float | None
    kwh: float | None
    kvarh: float | None
    kvah: float | None
    on: bool  # confirmed ON/OFF; set by apply_sample (a guess from kW until then)
    explicit_on: bool | None = None  # the gateway's own on/off, when it sends one
    max_demand: float | None = None
    max_demand_kva: float | None = None
    kvar_measured: bool = False


def _complete(d, machine, ts):
    kw = max(d["kw"], 0.0)
    pf = d.get("pf")
    kva = d.get("kva")
    if pf is None and kva:
        pf = min(kw / kva, 1.0)
    if kva is None:
        kva = kw / pf if pf else 0.0
    kvar = d.get("kvar")
    if kvar is None:
        kvar = math.sqrt(max(kva * kva - kw * kw, 0.0))
    current = d.get("current")
    if current is None:
        current = kva * 1000 / (math.sqrt(3) * (d.get("voltage") or settings.NOMINAL_VOLTAGE)) if kva else 0.0
    explicit = d.get("on")
    on = explicit if explicit is not None else kw > machine.on_threshold_kw
    return Sample(
        meter_id=d["meterId"], ts=ts, kw=kw, pf=pf, kva=kva, kvar=kvar, current=current,
        voltage=d.get("voltage"), frequency=d.get("frequency"),
        kwh=d.get("kwh"), kvarh=d.get("kvarh"), kvah=d.get("kvah"), on=bool(on),
        explicit_on=None if explicit is None else bool(explicit), max_demand=d.get("maxDemandKw"), max_demand_kva=d.get("maxDemandKva"),
        kvar_measured=d.get("kvar") is not None,
    )  # fmt: skip


def parse_payload(data, now):
    if not isinstance(data, dict):
        raise ApiError("Send a JSON object with a readings list.", 422, "validation")
    items = data.get("readings")
    if items is None:
        items = [data]
    if not isinstance(items, list) or not items:
        raise ApiError("readings must be a non-empty list.", 422, "validation")
    if len(items) > settings.INGEST_MAX_READINGS:
        raise ApiError(
            f"Send at most {settings.INGEST_MAX_READINGS} readings per request.", 413, "too_many_readings"
        )

    oldest = now - timedelta(days=settings.RAW_RETENTION_DAYS)
    newest = now + timedelta(seconds=settings.MAX_CLOCK_SKEW_SEC)
    good, rejected = [], []
    for index, item in enumerate(items):
        s = ReadingSerializer(data=item)
        if not s.is_valid():
            rejected.append({"index": index, "error": first_message(s.errors)})
            continue
        ts = s.validated_data.get("ts") or now
        if ts > newest:
            rejected.append({"index": index, "error": "Timestamp is in the future. Check the gateway clock."})
        elif ts < oldest:
            rejected.append({"index": index, "error": "Timestamp is too old."})
        else:
            good.append((s.validated_data, ts))
    return good, rejected


def _delta(new, old):
    if new is None or old is None or new < old:
        return None
    return new - old


def apply_sample(machine, state, s, hourly):
    c = metrics.get_calc(state)
    prev_ts, prev_kw = state.last_ts, state.kw
    now = s.ts.timestamp()
    dt = (s.ts - prev_ts).total_seconds() if prev_ts else None
    contiguous = dt is not None and dt <= settings.MAX_SAMPLE_GAP_SEC
    sorter = machine.type == Machine.Type.SORTEX

    local = timezone.localtime(s.ts)
    metrics.roll_periods(c, local)
    if state.today_date != shift_date(s.ts):
        state.today_date = shift_date(s.ts)

    hour = local_hour_start(s.ts)
    hr = hourly.get(hour)
    if hr is None:
        hr, _ = HourlyReport.objects.get_or_create(machine=machine, hour=hour)
        hourly[hour] = hr

    # ON/OFF and running time: active power only, with confirmation and hysteresis.
    was_on = bool(c["running"])
    credited = metrics.run_on_off(c, s.kw, now, machine.on_threshold_kw, explicit=s.explicit_on)
    metrics.credit_run(c, s.kw, s.pf, now, credited)
    running = bool(c["running"])
    s.on = running

    # Energy since the previous sample: the meter's own counter, falling back to power
    # integration when it is missing, was reset, or jumped implausibly.
    d_kwh = d_kvarh = d_kvah = 0.0
    if prev_ts is not None:
        d_kwh = metrics.update_energy(
            c, s.kwh, now, s.kw, prev_kw, machine.rated_kw, contiguous, count=was_on or credited > 0
        )
        d_kvarh = _delta(s.kvarh, state.total_kvarh) or 0.0
        d_kvah = _delta(s.kvah, state.total_kvah) or 0.0
    else:
        metrics.update_energy(c, s.kwh, now, s.kw, s.kw, machine.rated_kw, False)
    state.total_kwh = s.kwh if s.kwh is not None else (state.total_kwh or 0.0) + d_kwh
    if s.kvarh is not None:
        state.total_kvarh = s.kvarh
    if s.kvah is not None:
        state.total_kvah = s.kvah

    # Peak demand: the meter's value when sent, else the highest 15-minute average.
    if not sorter:
        if s.max_demand is not None:
            c["demand_meter"] = s.max_demand
        if s.max_demand_kva is not None:
            c["demand_kva_meter"] = s.max_demand_kva
        metrics.update_max_demand(c, s.kw, now)
        metrics.update_max_kva_demand(c, s.kva, now)
        kva_peak, _ = metrics.peak_kva(c)
        hr.max_demand_kva = max(hr.max_demand_kva, kva_peak)

    # kVAr is derived from kVA and kW when the gateway does not send it, so the triangle
    # check only means something when kVAr was measured.
    ok = metrics.power_triangle_ok(s.kw, s.kvar, s.kva) if s.kvar_measured else None
    if ok is not None:
        c["triangle_ok"] = ok

    if running and not was_on:
        hr.starts += 1
        state.run_start = from_ms(int((c["run_start"] or now) * 1000))
    if was_on and not running:
        hr.stops += 1
        state.last_stop = from_ms(int((c.get("last_off") or now) * 1000))
    if not running:
        state.run_start = None
    if credited > 0:
        hr.run_seconds += credited
        hr.run_kwh += max(s.kw, 0.0) * credited / 3600
        if not sorter and machine.rated_kw > 0:
            band = metrics.classify_load_band(s.kw, machine.rated_kw)
            if band == "idle":
                hr.idle_seconds += credited
                hr.idle_kwh += max(s.kw, 0.0) * credited / 3600
            elif band == "underload":
                hr.underload_seconds += credited
            elif band == "optimal":
                hr.optimal_seconds += credited
            else:
                hr.overload_seconds += credited
    if running and s.pf:
        hr.sum_pf += s.pf
        hr.pf_samples += 1

    hr.kwh += d_kwh
    hr.kvarh += d_kvarh
    hr.kvah += d_kvah
    hr.samples += 1
    hr.sum_kw += s.kw
    hr.max_kw = max(hr.max_kw, s.kw)
    hr.sum_kva += s.kva
    hr.max_kva = max(hr.max_kva, s.kva)
    hr.sum_current += s.current
    hr.max_current = max(hr.max_current, s.current)

    state.on, state.kw, state.pf = running, s.kw, s.pf
    state.kva, state.kvar, state.current = s.kva, s.kvar, s.current
    state.voltage, state.frequency = s.voltage, s.frequency
    state.last_ts = s.ts
    state.run_kwh = c["run_energy"]
    state.run_pf_sum, state.run_pf_n = c["pf_sum"], c["pf_n"]
    state.run_sec = (now - c["run_start"]) if running and c["run_start"] is not None else 0.0
    state.today_sec = c["runtime"]["today"]
    state.total_runtime_sec = c["runtime"]["total"]
    state.calc = c


def _keep_raw(state, s, prev_on, prev_last_ts):
    if state.last_raw_ts is None:
        return True
    gap = (s.ts - state.last_raw_ts).total_seconds()
    if gap >= settings.RAW_SAMPLE_INTERVAL_SEC:
        return True
    return gap > 0 and prev_last_ts is not None and s.ts > prev_last_ts and s.on != prev_on


def _auto_register(gateway, meter_id, machines):
    if len(machines) >= settings.MAX_AUTO_MACHINES_PER_GATEWAY:
        return None
    base = slugify(f"{gateway.serial_number or gateway.name}-{meter_id}")[:55] or "meter"
    candidate, n = base, 1
    while Machine.objects.filter(pk=candidate).exists():
        n += 1
        candidate = f"{base}-{n}"
    machine = Machine.objects.create(
        id=candidate, name=f"Meter {meter_id}", type=Machine.Type.SHELLER, rated_kw=0,
        gateway=gateway, meter_id=meter_id, position=len(machines), configured=True,
    )  # fmt: skip
    machines[meter_id] = machine
    return machine


@dataclass
class IngestResult:
    accepted: int = 0
    rejected: list = field(default_factory=list)
    unknown_meters: list = field(default_factory=list)
    machine_ids: list = field(default_factory=list)
    events: list = field(default_factory=list)


def ingest(gateway, data, now=None, ip=None):
    now = now or timezone.now()
    good, rejected = parse_payload(data, now)
    result = IngestResult(rejected=rejected)

    machines = {m.meter_id: m for m in Machine.objects.filter(gateway=gateway)}
    by_meter = defaultdict(list)
    for validated, ts in good:
        by_meter[validated["meterId"]].append((ts, validated))

    with transaction.atomic():
        Gateway.objects.filter(pk=gateway.pk).update(last_seen_at=now, last_ip=ip)

        for meter_id, items in by_meter.items():
            machine = machines.get(meter_id) or _auto_register(gateway, meter_id, machines)
            if machine is None:
                result.unknown_meters.append(meter_id)
                continue
            result.accepted += len(items)
            items.sort(key=lambda pair: pair[0])

            state, _ = MachineState.objects.select_for_update().get_or_create(machine=machine)
            hourly, raw, applied = {}, [], 0
            for ts, validated in items:
                s = _complete(validated, machine, ts)
                prev_on, prev_last_ts = state.on, state.last_ts
                late = prev_last_ts is not None and s.ts <= prev_last_ts
                if not late:  # a late or duplicate sample is stored raw at most, never counted twice
                    apply_sample(machine, state, s, hourly)
                    applied += 1
                if _keep_raw(state, s, prev_on, prev_last_ts):
                    raw.append(
                        Reading(
                            machine=machine, ts=s.ts, on=s.on, kw=s.kw, pf=s.pf, kva=s.kva,
                            kvar=s.kvar, current=s.current, voltage=s.voltage, frequency=s.frequency,
                        )  # fmt: skip
                    )
                    state.last_raw_ts = s.ts

            if raw:
                Reading.objects.bulk_create(raw, ignore_conflicts=True)
            if applied:
                state.received_at = now
                state.save()
                for report in hourly.values():
                    report.save()
                result.machine_ids.append(machine.pk)
                result.events.extend(evaluate_machine(machine, state, now))
    return result

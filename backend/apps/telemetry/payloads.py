from collections import defaultdict
from datetime import timedelta

from django.conf import settings
from django.utils import timezone

from apps.common.timeutil import local_day_start, shift_date, to_ms

from apps.plants.access import current_period_starts
from apps.plants.models import Machine

from . import metrics
from .models import HourlyReport


def hourly_rows_today(machine_ids, now):
    """Hourly reports of the last 7 production days (today included). The live figures only
    use today's rows; yesterday and the last 7 days are summed from the rest."""
    rows = defaultdict(list)
    machine_ids = list(machine_ids)
    qs = HourlyReport.objects.filter(machine_id__in=machine_ids, hour__gte=local_day_start(now, 6))
    # Hours before the current owner connected belong to someone else.
    gateway_of = dict(Machine.objects.filter(pk__in=machine_ids).values_list("pk", "gateway_id"))
    started = current_period_starts(set(gateway_of.values()))
    for row in qs:
        begin = started.get(gateway_of.get(row.machine_id))
        if begin is not None and row.hour <= begin - timedelta(hours=1):
            continue
        rows[row.machine_id].append(row)
    return rows


def _standard_kw(machine, avg_kw=None):
    """Expected input kW; at today's average running kW when the machine has run, else full load."""
    if not machine.rated_kw:
        return None
    low, high = metrics.expected_power_range(machine.rated_kw, avg_kw or None)
    return [round(low, 2), round(high, 2)]


def machine_payload(machine, state, hourly_rows, now):
    local_now = timezone.localtime(now)
    on = bool(state and state.on)

    hourly_kwh = [0.0] * 24
    today_run_kwh = 0.0
    today_run_sec = 0.0
    today_idle_sec = 0.0
    today_kvah = 0.0
    today_sum_kva = 0.0
    today_samples = 0
    # Slots run in clock-hour order; a slot is still in the future when it comes after `now`
    # within the production day (DAY_START_HOUR to DAY_START_HOUR next day).
    start_hour = settings.DAY_START_HOUR
    done = (local_now.hour - start_hour) % 24
    hour_on = [0 if (h - start_hour) % 24 <= done else 2 for h in range(24)]
    for row in hourly_rows:
        local = timezone.localtime(row.hour)
        if shift_date(local) == shift_date(local_now):
            hourly_kwh[local.hour] = round(row.kwh, 3)
            today_run_kwh += row.run_kwh
            today_run_sec += row.run_seconds
            today_idle_sec += row.idle_seconds
            today_kvah += row.kvah
            today_sum_kva += row.sum_kva
            today_samples += row.samples
            hour_on[local.hour] = 1 if row.run_seconds > 0 else 0

    # Average kVA while running: kVAh over run hours, else the mean of the day's samples.
    if today_run_sec > 0 and today_kvah > 0:
        today_avg_kva = today_kvah / (today_run_sec / 3600)
    elif today_samples > 0 and today_sum_kva > 0:
        today_avg_kva = today_sum_kva / today_samples
    else:
        today_avg_kva = None
    today_avg_kva = round(today_avg_kva, 2) if today_avg_kva and machine.type != Machine.Type.SORTEX else None

    if state is None:
        return {
            "id": machine.pk, "name": machine.name, "plant": machine.gateway.plant.name,
            "type": machine.type, "ratedKw": 0 if machine.type == Machine.Type.SORTEX else machine.rated_kw,
            "gatewayId": str(machine.gateway_id), "meterId": machine.meter_id,
            "on": False, "updatedAt": 0,
            "kw": 0, "pf": 0, "kva": 0, "kvar": 0, "current": 0, "voltage": 0, "loadFactor": 0,
            "totalKwh": 0, "totalKvarh": 0, "totalKvah": 0, "runKwh": 0, "todayRunKwh": round(today_run_kwh, 3),
            "todayIdleSec": int(today_idle_sec), "todayAvgKva": today_avg_kva,
            "runStart": None, "lastStop": None, "runSec": 0, "todaySec": 0,
            "totalRuntimeSec": 0, "avgPfRun": None,
            "hourlyKwh": hourly_kwh, "hourOn": hour_on, "dayStartHour": settings.DAY_START_HOUR,
            "periods": {
                **metrics.periods_view(metrics.new_calc(), machine.rated_kw, now, machine.type != Machine.Type.SORTEX),
                **metrics.past_periods(hourly_rows, now, machine.rated_kw, machine.type != Machine.Type.SORTEX),
            },
            "maxDemandKw": 0, "maxDemandSource": None, "instantLoad": 0,
            "maxDemandKva": None, "maxDemandKvaSource": None,
            "standardKw": _standard_kw(machine) if machine.type != Machine.Type.SORTEX else None,
            "lastRun": None, "readingCheck": None,
        }  # fmt: skip

    # Electrical values read 0 while the machine is off, except power factor, which keeps the last reading.
    kw = state.kw if on else 0
    pf = state.pf or 0
    kva = state.kva if on else 0
    kvar = state.kvar if on else 0
    current = state.current if on else 0
    load_factor = (kw / machine.rated_kw * 100) if on and machine.rated_kw else 0
    today_sec = state.today_sec if state.today_date == shift_date(now) else 0
    avg_pf_run = (state.run_pf_sum / state.run_pf_n) if on and state.run_pf_n else None

    c = metrics.get_calc(state)
    with_standard = machine.type != Machine.Type.SORTEX
    peak, peak_source = metrics.peak_kw(c)
    kva_peak, kva_source = metrics.peak_kva(c)
    last_run = None
    if c.get("last_run_sec"):
        last_run = {
            "start": int(c["run_start"] * 1000) if on and c.get("run_start") else None,
            "durationSec": int(c["last_run_sec"]),
            "energyKwh": round(c["last_run_energy"], 3),
            "avgPf": round(c["last_avg_pf"], 3) if c.get("last_avg_pf") is not None else None,
        }
    ok = c.get("triangle_ok")

    return {
        "id": machine.pk,
        "name": machine.name,
        "plant": machine.gateway.plant.name,
        "type": machine.type,
        "ratedKw": 0 if machine.type == Machine.Type.SORTEX else machine.rated_kw,
        "gatewayId": str(machine.gateway_id),
        "meterId": machine.meter_id,
        "on": on,
        "updatedAt": to_ms(state.received_at or state.last_ts) or 0,
        "kw": round(kw, 2),
        "pf": round(pf, 3),
        "kva": round(kva, 2),
        "kvar": round(kvar, 2),
        "current": round(current, 2),
        "voltage": round(state.voltage or 0, 1),
        "loadFactor": round(load_factor, 1),
        "totalKwh": round(state.total_kwh or 0, 2),
        "totalKvarh": round(state.total_kvarh or 0, 2),
        "totalKvah": round(state.total_kvah or 0, 2),
        "runKwh": round(state.run_kwh if on else (c.get("last_run_energy") or 0), 3),
        "todayRunKwh": round(today_run_kwh, 3),
        "todayIdleSec": int(today_idle_sec),
        "todayAvgKva": today_avg_kva,
        "runStart": to_ms(state.run_start) if on else None,
        "lastStop": to_ms(state.last_stop),
        "runSec": int(state.run_sec) if on else 0,
        "todaySec": int(today_sec),
        "totalRuntimeSec": int(state.total_runtime_sec),
        "avgPfRun": round(avg_pf_run, 3) if avg_pf_run is not None else (
            round(c["last_avg_pf"], 3) if c.get("last_avg_pf") is not None else None
        ),
        "hourlyKwh": hourly_kwh,
        "hourOn": hour_on,
        "dayStartHour": settings.DAY_START_HOUR,
        "periods": {
            **metrics.periods_view(c, machine.rated_kw, now, with_standard),
            **metrics.past_periods(hourly_rows, now, machine.rated_kw, with_standard, peak),
        },
        "maxDemandKw": round(peak, 2) if with_standard else 0,
        "maxDemandSource": peak_source if with_standard else None,
        "instantLoad": round(load_factor, 1),
        "maxDemandKva": round(kva_peak, 2) if with_standard and kva_peak > 0 else None,
        "maxDemandKvaSource": kva_source if with_standard and kva_peak > 0 else None,
        "standardKw": _standard_kw(machine, today_run_kwh / (today_run_sec / 3600) if today_run_sec > 0 else None)
        if with_standard
        else None,
        "lastRun": last_run,
        "readingCheck": None if ok is None else ("OK" if ok else "CHECK"),
    }


def build_payloads(machines, now=None):
    now = now or timezone.now()
    machines = list(machines)
    rows = hourly_rows_today([m.pk for m in machines], now)
    return [machine_payload(m, getattr(m, "state", None), rows.get(m.pk, []), now) for m in machines]

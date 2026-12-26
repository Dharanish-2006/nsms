from collections import defaultdict
from datetime import timedelta

from django.conf import settings
from django.db.models import Max, Sum
from django.utils import timezone

from apps.alerts.models import AlertEvent
from apps.common.timeutil import day_start_at, local_hour_start, shift_date, to_ms
from apps.plants.access import accessible_machines, data_owner, is_viewer, window_q
from apps.plants.models import Machine

from . import metrics
from .models import HourlyReport, Reading

KW_PER_HP = metrics.KW_PER_HP
ANALYTICS_RANGES = ("today", "yesterday", "last7", "month")
PROBLEM_TYPES = (
    "powerFactor",
    "overVoltage",
    "underVoltage",
    "overCurrent",
    "motorOverload",
    "noPaddyRunning",
)


def rated_hp(machine):
    return round(machine.rated_kw / KW_PER_HP, 1) if machine.rated_kw else None


def _range_bounds(range_id, now):
    local_now = timezone.localtime(now)
    today = shift_date(local_now)
    if range_id == "today":
        return day_start_at(today), local_now, "hour"
    if range_id == "yesterday":
        yday = today - timedelta(days=1)
        return day_start_at(yday), day_start_at(today), "hour"
    if range_id == "last7":
        return day_start_at(today - timedelta(days=6)), local_now, "day"
    if range_id == "month":
        return day_start_at(today.replace(day=1)), local_now, "day"
    raise ValueError(f"Unknown range: {range_id}")


def _time_slots(start, end, mode):
    slots = []
    if mode == "hour":
        cursor = local_hour_start(start)
        limit = end
        # Include at least the start hour, up to the hour containing `end`
        while (cursor < limit or not slots) and len(slots) < 48:
            slots.append((cursor, cursor.strftime("%H:00")))
            cursor += timedelta(hours=1)
    else:
        day = shift_date(start)
        last_day = shift_date(end - timedelta(seconds=1)) if end > start else day
        while day <= last_day and len(slots) < 62:
            slots.append((day, day.strftime("%d %b")))
            day += timedelta(days=1)
    return slots


def _machine_insight(is_motor, rated_hp_val, run_sec, idle_pct, idle_kwh, avg_load_pct, bands, available):
    if not is_motor:
        return {
            "tone": "idle",
            "headline": "Non-motor equipment",
            "detail": "Motor load insight and kVA demand apply to motor-driven machines only.",
        }
    if not rated_hp_val:
        return {
            "tone": "warn",
            "headline": "Motor rating not set",
            "detail": "Set the motor HP in Settings to unlock load bands and sizing insights.",
        }
    if run_sec <= 0:
        return {
            "tone": "idle",
            "headline": "No runtime recorded",
            "detail": "This motor has not run during the selected period.",
        }
    if not available:
        return {
            "tone": "idle",
            "headline": f"Average load {avg_load_pct:.0f}%",
            "detail": "Detailed time-in-band breakdown collects as new readings arrive.",
        }
    band_total = max(
        1,
        bands["idleSec"] + bands["underloadSec"] + bands["optimalSec"] + bands["overloadSec"],
    )
    overload_pct = bands["overloadSec"] / band_total * 100
    optimal_pct = bands["optimalSec"] / band_total * 100
    if overload_pct >= 25:
        return {
            "tone": "bad",
            "headline": "Frequent overload operation",
            "detail": f"{overload_pct:.0f}% of runtime exceeded {settings.LOAD_BAND_OVERLOAD_PCT:.0f}% load. Inspect feed rate or motor sizing.",
        }
    if idle_pct >= 25:
        return {
            "tone": "warn",
            "headline": "High suspected idle runtime",
            "detail": f"{idle_pct:.0f}% of runtime ran at or below 10% load ({idle_kwh:.1f} kWh wasted).",
        }
    if avg_load_pct < 50:
        return {
            "tone": "warn",
            "headline": "Underloaded operation",
            "detail": f"Averaged {avg_load_pct:.0f}% of {rated_hp_val} HP. Motor may be running lightly or oversized.",
        }
    return {
        "tone": "ok",
        "headline": "Healthy operating load",
        "detail": f"{optimal_pct:.0f}% of runtime stayed in the {settings.LOAD_BAND_UNDERLOAD_PCT:.0f}–{settings.LOAD_BAND_OVERLOAD_PCT:.0f}% optimal load band.",
    }


def owner_report_rows(user, start, end, machines=None):
    if machines is None:
        machines = list(accessible_machines(user))
    ids = [m.pk for m in machines]
    agg = (
        HourlyReport.objects.filter(window_q(user), machine_id__in=ids, hour__gte=start, hour__lt=end)
        .values("machine_id")
        .annotate(
            kwh=Sum("kwh"), run_kwh=Sum("run_kwh"), kvarh=Sum("kvarh"), kvah=Sum("kvah"),
            run_seconds=Sum("run_seconds"), samples=Sum("samples"), sum_kw=Sum("sum_kw"),
            max_kw=Max("max_kw"), max_current=Max("max_current"),
            pf_samples=Sum("pf_samples"), sum_pf=Sum("sum_pf"),
        )
    )  # fmt: skip
    by_machine = {r["machine_id"]: r for r in agg}
    rows = []
    for m in machines:
        r = by_machine.get(m.pk)
        n = (r["samples"] or 0) if r else 0
        rows.append(
            {
                "machineId": m.pk,
                "machineName": m.name,
                "plant": m.gateway.plant.name,
                "motorHp": rated_hp(m),
                "kwh": round(r["kwh"] or 0, 2) if r else 0,
                "runKwh": round(r["run_kwh"] or 0, 2) if r else 0,
                "kvarh": round(r["kvarh"] or 0, 2) if r else 0,
                "kvah": round(r["kvah"] or 0, 2) if r else 0,
                "runSeconds": int(r["run_seconds"] or 0) if r else 0,
                "avgKw": round(r["sum_kw"] / n, 2) if r and n else 0,
                "maxKw": round(r["max_kw"] or 0, 2) if r else 0,
                "avgPf": round(r["sum_pf"] / r["pf_samples"], 3) if r and r["pf_samples"] else None,
                "maxCurrent": round(r["max_current"] or 0, 2) if r else 0,
                "samples": n,
            }
        )  # fmt: skip
    return rows


TIMELINE_GAP_SEC = 120  # a longer silence in the readings ends a running stretch


def _stretches(rows, day_start, day_end, now):
    """Running stretches [(start, end, ongoing)] from a machine's raw readings, oldest first.
    `rows` is [(ts, on)] sorted by time and may begin before the day to carry its state in."""
    out, begin, last_on = [], None, None
    for ts, on in rows:
        if begin is not None and (ts - last_on).total_seconds() > TIMELINE_GAP_SEC:
            out.append([begin, last_on])  # data stopped arriving while it was on
            begin = None
        if on:
            if begin is None:
                begin = ts
            last_on = ts
        elif begin is not None:
            out.append([begin, ts])
            begin = None
    ongoing = False
    if begin is not None:
        fresh = (now - last_on).total_seconds() <= TIMELINE_GAP_SEC
        ongoing = fresh and last_on <= now < day_end
        out.append([begin, min(now, day_end) if fresh else last_on])
    clipped = []
    for i, (st, en) in enumerate(out):
        st, en = max(st, day_start), min(en, day_end)
        if en > st:
            clipped.append(
                {"startMs": to_ms(st), "endMs": to_ms(en), "ongoing": ongoing and i == len(out) - 1}
            )
    return clipped


def day_timeline(user, plant=None, day=None, now=None):
    """One production day (06:00 to 06:00) as a run timeline per machine: the real running
    stretches from the raw readings (kept RAW_RETENTION_DAYS) and the seconds run in each hour.
    Older days have no raw readings, so only the hourly seconds are returned ("exact": false)."""
    now = now or timezone.now()
    day = day or shift_date(now)
    day_start = day_start_at(day)
    day_end = day_start_at(day + timedelta(days=1))

    machines_qs = accessible_machines(user).select_related("gateway__plant")
    if plant:
        machines_qs = machines_qs.filter(gateway__plant__name=plant)
    machines = list(machines_qs.order_by("gateway_id", "meter_id", "name"))
    ids = [m.pk for m in machines]

    hourly = defaultdict(lambda: [0.0] * 24)
    start_hour = settings.DAY_START_HOUR
    for r in HourlyReport.objects.filter(
        window_q(user), machine_id__in=ids, hour__gte=day_start, hour__lt=day_end
    ):
        hourly[r.machine_id][(timezone.localtime(r.hour).hour - start_hour) % 24] += r.run_seconds

    # Readings just before the day carry in whether a machine was already running at 06:00.
    lead = day_start - timedelta(seconds=TIMELINE_GAP_SEC)
    by_machine = defaultdict(list)
    for mid, ts, on in (
        Reading.objects.filter(
            window_q(user, gateway_field="machine__gateway", time_field="ts", pad=timedelta(0)),
            machine_id__in=ids, ts__gte=lead, ts__lt=day_end,
        )
        .order_by("ts")
        .values_list("machine_id", "ts", "on")
        .iterator()
    ):
        by_machine[mid].append((ts, on))

    exact = any(by_machine[i] for i in ids)
    rows = []
    for m in machines:
        rows.append(
            {
                "machineId": m.pk,
                "machineName": m.name,
                "hourRunSec": [round(min(3600.0, v), 1) for v in hourly[m.pk]],
                "stretches": _stretches(by_machine[m.pk], day_start, day_end, now) if exact else [],
            }
        )
    return {
        "date": day.isoformat(),
        "startMs": to_ms(day_start),
        "endMs": to_ms(day_end),
        "nowMs": to_ms(now),
        "exact": exact,
        "hours": [f"{(start_hour + i) % 24:02d}:00" for i in range(24)],
        "plant": plant or (machines[0].gateway.plant.name if machines else None),
        "machines": rows,
    }


def reports_analytics(user, plant=None, range_id="today", machine_id=None, now=None):
    now = now or timezone.now()
    start, end, mode = _range_bounds(range_id, now)

    machines_qs = accessible_machines(user).select_related("gateway__plant", "state")
    if plant:
        machines_qs = machines_qs.filter(gateway__plant__name=plant)
    machines = list(machines_qs)
    ids = [m.pk for m in machines]

    hourly_qs = HourlyReport.objects.filter(
        window_q(user), machine_id__in=ids, hour__gte=start, hour__lt=end
    ).order_by("hour")
    hourly_by_machine = defaultdict(list)
    for hr in hourly_qs:
        hourly_by_machine[hr.machine_id].append(hr)

    events_qs = AlertEvent.objects.filter(
        window_q(user, gateway_field="machine__gateway", time_field="occurred_at"),
        machine_id__in=ids,
        kind=AlertEvent.Kind.RAISED,
        occurred_at__gte=start,
        occurred_at__lt=end,
    ).order_by("occurred_at")
    if not is_viewer(user):
        events_qs = events_qs.filter(owner=data_owner(user))

    problems_by_machine = defaultdict(lambda: {"counts": defaultdict(int), "last": None})
    slots = _time_slots(start, end, mode)
    problem_buckets = {k: defaultdict(int) for k, _ in slots}
    for ev in events_qs:
        pm = problems_by_machine[ev.machine_id]
        pm["counts"][ev.param] += 1
        pm["last"] = to_ms(ev.occurred_at)
        slot_key = local_hour_start(ev.occurred_at) if mode == "hour" else shift_date(ev.occurred_at)
        if slot_key in problem_buckets:
            problem_buckets[slot_key][ev.param] += 1

    # Energy while running, the same figure as the report cards (stand-by draw is left out).
    total_plant_kwh = sum(sum(r.run_kwh for r in hourly_by_machine[m.pk]) for m in machines)
    machine_rows = []
    selected_obj = None

    for m in machines:
        m_rows = hourly_by_machine[m.pk]
        is_motor = m.type != Machine.Type.SORTEX
        hp = rated_hp(m) if is_motor else None

        run_sec = int(sum(r.run_seconds for r in m_rows))
        idle_sec = min(int(sum(r.idle_seconds for r in m_rows)), run_sec) if is_motor else 0
        loaded_sec = max(0, run_sec - idle_sec)
        idle_pct = round(idle_sec / run_sec * 100, 1) if (is_motor and run_sec > 0) else 0.0
        idle_kwh = round(sum(r.idle_kwh for r in m_rows), 2) if is_motor else 0.0

        run_kwh_raw = sum(r.run_kwh for r in m_rows)
        kwh = round(run_kwh_raw, 2)
        run_kwh = round(run_kwh_raw, 2)
        samples = sum(r.samples for r in m_rows)
        avg_kw = round(sum(r.sum_kw for r in m_rows) / samples, 2) if samples > 0 else 0.0
        max_kw = round(max((r.max_kw for r in m_rows), default=0.0), 2)

        avg_run_kw = (run_kwh_raw / (run_sec / 3600)) if run_sec > 0 else 0.0
        avg_load_pct = (
            round(metrics.load_pct(avg_run_kw, m.rated_kw), 1)
            if (is_motor and m.rated_kw > 0 and run_sec > 0)
            else 0.0
        )
        peak_load_pct = (
            round(metrics.load_pct(max_kw, m.rated_kw), 1)
            if (is_motor and m.rated_kw > 0 and max_kw > 0)
            else 0.0
        )

        pf_n = sum(r.pf_samples for r in m_rows)
        avg_pf = round(sum(r.sum_pf for r in m_rows) / pf_n, 3) if pf_n > 0 else None
        avg_kva = round(sum(r.sum_kva for r in m_rows) / samples, 2) if samples > 0 else 0.0
        max_kva = round(max((r.max_kva for r in m_rows), default=0.0), 2)

        state = getattr(m, "state", None)
        calc = metrics.get_calc(state) if state is not None else {}
        live_peak_kva, live_kva_src = metrics.peak_kva(calc) if (state is not None and is_motor) else (0.0, None)
        hr_demand_kva = max((r.max_demand_kva for r in m_rows), default=0.0)
        if not is_motor:
            peak_demand_kva, demand_source = None, None
        elif hr_demand_kva > 0:
            peak_demand_kva = round(hr_demand_kva, 2)
            demand_source = "METER" if calc.get("demand_kva_meter") is not None else "SOFTWARE"
        elif range_id == "today" and live_peak_kva > 0:
            peak_demand_kva = round(live_peak_kva, 2)
            demand_source = live_kva_src
        elif max_kva > 0:
            peak_demand_kva = max_kva
            demand_source = "SOFTWARE"
        else:
            peak_demand_kva, demand_source = None, None

        hours = run_sec / 3600
        if is_motor and m.rated_kw > 0:
            low, high = metrics.expected_energy_range(run_kwh_raw, hours, m.rated_kw)
            expected_min = round(low, 2)
            expected_max = round(high, 2)
            standard = metrics.energy_vs_standard(run_kwh_raw, hours, m.rated_kw)
        else:
            expected_min = expected_max = standard = None

        underload_sec = int(sum(r.underload_seconds for r in m_rows)) if is_motor else 0
        optimal_sec = int(sum(r.optimal_seconds for r in m_rows)) if is_motor else 0
        overload_sec = int(sum(r.overload_seconds for r in m_rows)) if is_motor else 0
        bands_available = is_motor and m.rated_kw > 0 and (idle_sec + underload_sec + optimal_sec + overload_sec) > 0

        pm = problems_by_machine[m.pk]
        problem_counts = {key: pm["counts"][key] for key in PROBLEM_TYPES}
        problem_count = sum(problem_counts.values())
        row = {
            "machineId": m.pk,
            "machineName": m.name,
            "type": m.type,
            "ratedKw": 0 if not is_motor else m.rated_kw,
            "ratedHp": hp,
            "runSec": run_sec,
            "switchOns": sum(r.starts for r in m_rows),
            "switchOffs": sum(r.stops for r in m_rows),
            "loadedSec": loaded_sec,
            "idleSec": idle_sec,
            "idlePct": idle_pct,
            "idleKwh": idle_kwh,
            "kwh": kwh,
            "runKwh": run_kwh,
            "energySharePct": round(kwh / total_plant_kwh * 100, 1) if total_plant_kwh > 0 else 0.0,
            "expectedMinKwh": expected_min,
            "expectedMaxKwh": expected_max,
            "standard": standard,
            "avgKw": avg_kw,
            "maxKw": max_kw,
            "avgLoadPct": avg_load_pct,
            "peakLoadPct": peak_load_pct,
            "avgPf": avg_pf,
            "avgKva": avg_kva,
            "maxKva": max_kva,
            "peakDemandKva": peak_demand_kva,
            "demandKvaSource": demand_source,
            "problemCount": problem_count,
            "problemCounts": problem_counts,
            "lastProblemAt": pm["last"],
            "loadBands": {
                "available": bands_available,
                "idleSec": idle_sec,
                "underloadSec": underload_sec,
                "optimalSec": optimal_sec,
                "overloadSec": overload_sec,
            },
        }
        machine_rows.append(row)
        if machine_id and m.pk == machine_id:
            selected_obj = (m, row)

    if selected_obj is None and machine_rows:
        first_motor = next(
            ((m, r) for m, r in zip(machines, machine_rows) if m.type != Machine.Type.SORTEX),
            (machines[0], machine_rows[0]),
        )
        selected_obj = first_motor

    selected_payload = None
    if selected_obj is not None:
        sm, srow = selected_obj
        is_motor = sm.type != Machine.Type.SORTEX
        eff = metrics.efficiency_for_hp(srow["ratedHp"]) if srow["ratedHp"] else None
        avg_run_kw = (srow["runKwh"] / (srow["runSec"] / 3600)) if srow["runSec"] > 0 else 0.0
        eff_used = eff if eff is not None else 0.90
        avg_output_hp = round(avg_run_kw * eff_used / KW_PER_HP, 1) if (is_motor and avg_run_kw > 0) else 0.0

        slot_data = {
            k: {"samples": 0, "sum_kva": 0.0, "max_kva": 0.0, "demand_kva": 0.0, "sum_kw": 0.0}
            for k, _ in slots
        }
        for hr in hourly_by_machine[sm.pk]:
            k = local_hour_start(hr.hour) if mode == "hour" else shift_date(hr.hour)
            if k in slot_data:
                sd = slot_data[k]
                sd["samples"] += hr.samples
                sd["sum_kva"] += hr.sum_kva
                sd["max_kva"] = max(sd["max_kva"], hr.max_kva)
                sd["demand_kva"] = max(sd["demand_kva"], hr.max_demand_kva or hr.max_kva)
                sd["sum_kw"] += hr.sum_kw

        series = []
        for k, label in slots:
            sd = slot_data[k]
            ts_dt = k if mode == "hour" else day_start_at(k)
            n = sd["samples"]
            series.append(
                {
                    "t": to_ms(ts_dt),
                    "label": label,
                    "avgKva": round(sd["sum_kva"] / n, 2) if n else 0.0,
                    "peakKva": round(sd["max_kva"], 2),
                    "demandKva": round(sd["demand_kva"], 2),
                    "avgKw": round(sd["sum_kw"] / n, 2) if n else 0.0,
                }
            )

        selected_payload = {
            "machineId": sm.pk,
            "machineName": sm.name,
            "type": sm.type,
            "ratedKw": srow["ratedKw"],
            "ratedHp": srow["ratedHp"],
            "avgEfficiency": eff,
            "avgOutputHp": avg_output_hp,
            "avgLoadPct": srow["avgLoadPct"],
            "peakLoadPct": srow["peakLoadPct"],
            "loadBands": srow["loadBands"],
            "insight": _machine_insight(
                is_motor,
                srow["ratedHp"],
                srow["runSec"],
                srow["idlePct"],
                srow["idleKwh"],
                srow["avgLoadPct"],
                srow["loadBands"],
                srow["loadBands"]["available"],
            ),
            "kvaDemand": {
                "peakDemandKva": srow["peakDemandKva"],
                "source": srow["demandKvaSource"],
                "avgKva": srow["avgKva"],
                "maxKva": srow["maxKva"],
                "avgKw": srow["avgKw"],
                "series": series,
            },
        }

    problem_timeline = [
        {
            "t": to_ms(k if mode == "hour" else day_start_at(k)),
            "label": label,
            "problemCounts": {key: problem_buckets[k][key] for key in PROBLEM_TYPES},
        }
        for k, label in slots
    ]

    return {
        "range": range_id,
        "plant": plant or (machines[0].gateway.plant.name if machines else None),
        "startMs": to_ms(start),
        "endMs": to_ms(end),
        "totals": {
            "totalKwh": round(total_plant_kwh, 2),
            "totalRunSec": sum(r["runSec"] for r in machine_rows),
            "totalIdleSec": sum(r["idleSec"] for r in machine_rows),
            "totalIdleKwh": round(sum(r["idleKwh"] for r in machine_rows), 2),
            "totalProblems": sum(r["problemCount"] for r in machine_rows),
        },
        "machines": machine_rows,
        "problemTimeline": problem_timeline,
        "selectedMachine": selected_payload,
    }


FORECAST_RANGES = ("month", "last7")


def forecast_inputs(user, plant=None, range_id="month", now=None):
    """Average motor load per machine over last calendar month ("month") or the last 7 production
    days ("last7"): the starting point of the Production Forecast. The page does the what-if arithmetic; this only supplies the facts.

    Only motor machines with a rated HP and some running time can be forecast; the others are
    listed under "unavailable" with the reason, so the page can explain their absence.
    """
    now = now or timezone.now()
    today = shift_date(timezone.localtime(now))
    first_this = today.replace(day=1)
    if range_id == "last7":
        start, end = day_start_at(today - timedelta(days=6)), timezone.localtime(now)
        label = "Last 7 days"
    else:
        first_prev = (first_this - timedelta(days=1)).replace(day=1)
        start, end = day_start_at(first_prev), day_start_at(first_this)
        label = first_prev.strftime("%B %Y")

    machines_qs = accessible_machines(user).select_related("gateway__plant")
    if plant:
        machines_qs = machines_qs.filter(gateway__plant__name=plant)
    machines = list(machines_qs.order_by("gateway_id", "meter_id", "name"))
    hourly = defaultdict(lambda: {"run_sec": 0.0, "run_kwh": 0.0})
    rows = HourlyReport.objects.filter(
        window_q(user), machine_id__in=[m.pk for m in machines], hour__gte=start, hour__lt=end
    )
    for r in rows:
        agg = hourly[r.machine_id]
        agg["run_sec"] += r.run_seconds
        agg["run_kwh"] += r.run_kwh

    usable, unavailable = [], []
    for m in machines:
        if m.type == Machine.Type.SORTEX:
            continue  # no motor rating, so no load to forecast
        run_sec = hourly[m.pk]["run_sec"]
        if m.rated_kw <= 0:
            unavailable.append({"machineName": m.name, "reason": "Motor HP is not set."})
            continue
        if run_sec <= 0:
            unavailable.append({"machineName": m.name, "reason": "It did not run in this period."})
            continue
        hours = run_sec / 3600
        avg_kw = hourly[m.pk]["run_kwh"] / hours
        usable.append(
            {
                "machineId": m.pk,
                "machineName": m.name,
                "type": m.type,
                "ratedHp": rated_hp(m),
                "ratedKw": m.rated_kw,
                "runHours": round(hours, 2),
                "avgRunKw": round(avg_kw, 3),
                "avgLoadPct": round(metrics.load_pct(avg_kw, m.rated_kw), 1),
            }
        )
    last_run = (
        HourlyReport.objects.filter(window_q(user), machine_id__in=[m.pk for m in machines], run_seconds__gt=0)
        .order_by("-hour")
        .values_list("hour", flat=True)
        .first()
    )
    return {
        "period": {"start": to_ms(start), "end": to_ms(end), "label": label},
        "machines": usable,
        "unavailable": unavailable,
        "lastRunAt": to_ms(last_run) if last_run else None,  # lets the page say when data last arrived
    }

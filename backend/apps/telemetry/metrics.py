"""Smart-milling calculations.

A direct port of the formulas in "Smart Milling Calculations with Python Code"
(read_voltage.py), applied to every reading the gateway sends instead of every
30 seconds:

  * ON / OFF from active power only, with confirmation and a hysteresis band
  * running time for today, this week, this month and in total (split at midnight)
  * energy for the same four periods, from the meter's kWh counter
  * maximum demand: the meter's own value, else the highest 15-minute average
  * load factor (shown as Production Output) and the instant load factor
  * the industry-standard energy range and where the actual energy falls
  * energy and average power factor of the present or last run
  * a kW / kVAr / kVA agreement check

All state lives in one JSON dict (`MachineState.calc`) so it survives restarts.
Times inside the dict are epoch seconds; days, weeks and months follow the
server's local time zone (IST).
"""

import math
from datetime import datetime, timedelta

from django.conf import settings
from django.utils import timezone

from apps.common.timeutil import day_start_at, shift_date

PERIODS = ("today", "week", "month", "total")
HISTORY_LIMIT = 4000
KW_PER_HP = 0.7457


def _local(ts):
    return datetime.fromtimestamp(ts, tz=timezone.get_current_timezone())


def new_calc():
    return {
        "running": False,
        "on_streak": 0,
        "off_streak": 0,
        "cand_on": None,
        "cand_off": None,
        "pending": 0.0,
        "last_ts": None,
        "run_start": None,
        "run_energy": 0.0,
        "pf_sum": 0.0,
        "pf_n": 0,
        "last_run_sec": None,
        "last_run_energy": None,
        "last_avg_pf": None,
        "keys": {"today": None, "week": None, "month": None},
        "runtime": dict.fromkeys(PERIODS, 0.0),
        "energy": dict.fromkeys(PERIODS, 0.0),
        "kwh_ref": None,
        "kwh_ts": None,
        "energy_ts": None,
        "integrated": 0.0,
        "last_off": None,
        "history": [],
        "history_kva": [],
        "demand_calc": 0.0,
        "demand_kva_calc": 0.0,
        "demand_meter": None,
        "demand_kva_meter": None,
        "triangle_warned": False,
    }


def get_calc(state):
    c = state.calc if isinstance(state.calc, dict) else {}
    base = new_calc()
    base.update(c)
    for key in ("keys", "runtime", "energy"):
        merged = dict(new_calc()[key])
        merged.update(base.get(key) or {})
        base[key] = merged
    return base


# ---------------------------------------------------------------- periods


def period_keys(dt):
    day = shift_date(dt)  # the production day: 06:00 to 06:00 by default
    week_start = day - timedelta(days=(day.weekday() - settings.WEEK_START_DAY) % 7)
    return {"today": day.isoformat(), "week": week_start.isoformat(), "month": day.strftime("%Y-%m")}


def roll_periods(c, dt):
    """Start a new day / week / month counter when the date changed. Total is never reset."""
    for period, key in period_keys(dt).items():
        if c["keys"].get(period) == key:
            continue
        c["runtime"][period] = 0.0
        c["energy"][period] = 0.0
        c["keys"][period] = key


def add_running_time(c, start_ts, end_ts):
    """Add the running interval to all four counters, splitting it at midnight."""
    if end_ts <= start_ts:
        return
    cursor = _local(start_ts)
    end = _local(end_ts)
    guard = 0
    while guard < 400:
        guard += 1
        roll_periods(c, cursor)
        midnight = day_start_at(shift_date(cursor) + timedelta(days=1))  # next day boundary
        if end <= midnight:
            seconds = (end - cursor).total_seconds()
            for period in PERIODS:
                c["runtime"][period] += seconds
            break
        seconds = (midnight - cursor).total_seconds()
        for period in PERIODS:
            c["runtime"][period] += seconds
        cursor = midnight
    roll_periods(c, end)


def format_runtime(seconds):
    """D:HH:MM (days : hours : minutes)."""
    seconds = int(max(0, seconds or 0))
    return f"{seconds // 86400}:{(seconds % 86400) // 3600:02d}:{(seconds % 3600) // 60:02d}"


# ---------------------------------------------------------------- ON / OFF


def run_on_off(c, kw, now, on_threshold, explicit=None):
    """Update ON/OFF from active power. Returns the running seconds to credit for this reading.

    ON  : kW above the threshold for ON_CONFIRM_SEC seconds (and ON_CONFIRM_READINGS readings)
    OFF : kW below threshold x 0.8 for OFF_CONFIRM_SEC seconds (and OFF_CONFIRM_READINGS readings)
    In between (hysteresis band) nothing changes.
    The ON time is the first reading above the threshold, the OFF time the first reading below.
    `explicit` (a gateway that sends its own on/off) bypasses the confirmation.
    """
    off_threshold = on_threshold * settings.OFF_THRESHOLD_RATIO
    previous = c["last_ts"]
    elapsed = 0.0
    if previous is not None:
        gap = now - previous
        if 0 < gap <= settings.MAX_ELAPSED_FOR_RUNTIME_SEC:
            elapsed = gap
    credited = 0.0

    if explicit is not None:
        if explicit and not c["running"]:
            _start_run(c, now)
            credited = elapsed
        elif not explicit and c["running"]:
            _stop_run(c, now)
        elif explicit:
            credited = elapsed
    elif not c["running"]:
        if kw > on_threshold:
            c["on_streak"] += 1
            if c["on_streak"] == 1:
                c["cand_on"] = now
            cand = c["cand_on"] if c["cand_on"] is not None else now
            if c["on_streak"] >= settings.ON_CONFIRM_READINGS and now - cand >= settings.ON_CONFIRM_SEC:
                _start_run(c, cand)
                span = now - cand
                credited = span if 0 <= span <= settings.MAX_ELAPSED_FOR_RUNTIME_SEC else 0.0
                c["on_streak"] = 0
        else:
            c["on_streak"] = 0
    else:
        if kw >= off_threshold:
            credited = c["pending"] + elapsed
            c["pending"] = 0.0
            c["off_streak"] = 0
        else:
            c["off_streak"] += 1
            if c["off_streak"] == 1:
                c["cand_off"] = now
                credited = elapsed
                c["pending"] = 0.0
            else:
                c["pending"] += elapsed
            started = c["cand_off"] if c["cand_off"] is not None else now
            if c["off_streak"] >= settings.OFF_CONFIRM_READINGS and now - started >= settings.OFF_CONFIRM_SEC:
                _stop_run(c, c["cand_off"] if c["cand_off"] is not None else now)
    c["last_ts"] = now
    return credited


def _start_run(c, start_ts):
    c["running"] = True
    c["run_start"] = start_ts
    c["run_energy"] = 0.0
    c["pf_sum"] = 0.0
    c["pf_n"] = 0
    c["off_streak"] = 0
    c["pending"] = 0.0


def _stop_run(c, off_ts):
    c["running"] = False
    if c["run_start"] is not None:
        c["last_run_sec"] = max(0.0, off_ts - c["run_start"])
        c["last_run_energy"] = c["run_energy"]
        if c["pf_n"] > 0:
            c["last_avg_pf"] = c["pf_sum"] / c["pf_n"]
    c["last_off"] = off_ts
    c["run_start"] = None
    c["pending"] = 0.0
    c["off_streak"] = 0
    c["on_streak"] = 0


def credit_run(c, kw, pf, now, credited, track_energy=True):
    """Add the credited seconds to the running-time counters and the present run."""
    if credited > 0:
        add_running_time(c, now - credited, now)
        if track_energy:
            c["run_energy"] += max(kw, 0.0) * credited / 3600
    # average PF of the run: only while really running, not during an OFF confirmation
    if c["running"] and c["off_streak"] == 0 and pf:
        c["pf_sum"] += pf
        c["pf_n"] += 1
    return credited


# ---------------------------------------------------------------- energy


def update_energy(c, kwh_now, now, kw_now, kw_prev, rated_kw, contiguous, count=True):
    """Energy used since the previous reading, kWh (always returned, for the hourly chart).

    It is added to the today / week / month / total counters only when `count` is true,
    i.e. when the motor was running, so the counters compare fairly with the running hours.

    The meter's own kWh counter is preferred (with reset and impossible-jump checks).
    When it is missing, power is integrated, and that amount is deducted when the
    counter next arrives so nothing is counted twice.
    """
    prev_ts = c["energy_ts"]
    gap = max(now - prev_ts, 0.0) if prev_ts is not None else 0.0
    integrated = ((kw_prev + kw_now) / 2 * gap / 3600) if (contiguous and prev_ts is not None) else 0.0
    added = 0.0

    if kwh_now is None:
        added = integrated
        c["integrated"] += integrated
    elif c["kwh_ref"] is None:
        c["kwh_ref"] = kwh_now
        c["integrated"] = 0.0
        added = integrated
    else:
        delta = kwh_now - c["kwh_ref"]
        counter_gap = max(now - c["kwh_ts"], 0.0) if c["kwh_ts"] is not None else gap
        limit = (
            max(rated_kw, kw_now, kw_prev, 1.0) * settings.ENERGY_SPIKE_FACTOR * counter_gap / 3600
            + settings.ENERGY_SPIKE_MARGIN_KWH
        )
        if delta < -settings.ENERGY_RESET_TOLERANCE_KWH:
            c["kwh_ref"] = kwh_now  # meter reset: nothing added, count from the new value
            c["integrated"] = 0.0
        elif delta > limit:
            c["kwh_ref"] = kwh_now  # impossible jump: ignored
            c["integrated"] = 0.0
        elif delta > 0:
            added = max(delta - c["integrated"], 0.0)
            c["kwh_ref"] = kwh_now
            c["integrated"] = 0.0
        # a drop between 0 and the tolerance is rounding noise: keep the old reference
    c["energy_ts"] = now
    if kwh_now is not None:
        c["kwh_ts"] = now

    if added > 0:
        roll_periods(c, _local(now))
        if count:
            for period in PERIODS:
                c["energy"][period] += added
    return added


# ---------------------------------------------------------------- demand


def _update_rolling_peak(c, history_key, demand_key, value, now):
    """Highest average over the last DEMAND_WINDOW_MINUTES; it never goes down."""
    cutoff = now - settings.DEMAND_WINDOW_MINUTES * 60
    history = [h for h in c.get(history_key, []) if h[0] >= cutoff]
    history.append([now, max(value, 0.0)])
    c[history_key] = history[-HISTORY_LIMIT:]
    average = sum(p for _, p in c[history_key]) / len(c[history_key])
    if average > c.get(demand_key, 0.0):
        c[demand_key] = average
    return c[demand_key]


def update_max_demand(c, kw, now):
    """Highest average kW over the last DEMAND_WINDOW_MINUTES; it never goes down."""
    return _update_rolling_peak(c, "history", "demand_calc", kw, now)


def update_max_kva_demand(c, kva, now):
    """Highest average kVA over the last DEMAND_WINDOW_MINUTES; it never goes down."""
    return _update_rolling_peak(c, "history_kva", "demand_kva_calc", kva, now)


def peak_kw(c):
    """(peak kW, source): the meter's value when it reports one, else the software value."""
    if c.get("demand_meter") is not None:
        return c["demand_meter"], "METER"
    if c["demand_calc"] > 0:
        return c["demand_calc"], "SOFTWARE"
    return 0.0, None


def peak_kva(c):
    """(peak kVA, source): the meter's value when it reports one, else the software 15-min value."""
    if c.get("demand_kva_meter") is not None:
        return c["demand_kva_meter"], "METER"
    if c.get("demand_kva_calc", 0.0) > 0:
        return c["demand_kva_calc"], "SOFTWARE"
    return 0.0, None


def efficiency_for_hp(hp):
    """Assumed motor efficiency by rated HP (matches frontend motor.js)."""
    if not hp or hp < 1 or hp > 50:
        return None
    if hp <= 5:
        return 0.80
    if hp <= 15:
        return 0.85
    return 0.90


def load_pct(kw, rated_kw):
    """Motor load % using efficiency-adjusted output HP for 1-50 HP, else electrical kW/rated_kw."""
    if not rated_kw or rated_kw <= 0 or kw is None or kw < 0:
        return 0.0
    rated_hp = rated_kw / KW_PER_HP
    eff = efficiency_for_hp(rated_hp)
    if eff is not None:
        return (kw * eff / KW_PER_HP) / rated_hp * 100
    return (kw / rated_kw) * 100


def classify_load_band(kw, rated_kw):
    """Classify running load % into idle / underload / optimal / overload."""
    pct = load_pct(kw, rated_kw)
    # Idle: up to 10 %; underload 10.01-70 %; optimal 70.01-90 %; overload above 90 %.
    if pct <= settings.IDLE_LOAD_THRESHOLD_RATIO * 100:
        return "idle"
    if pct <= settings.LOAD_BAND_UNDERLOAD_PCT:
        return "underload"
    if pct <= settings.LOAD_BAND_OVERLOAD_PCT:
        return "optimal"
    return "overload"


# ---------------------------------------------------------------- standard range


def average_load_fraction(avg_kw, rated_kw):
    """Average motor load as a fraction of rating, on the output basis: kW x efficiency / rated kW.
    The efficiency is the assumed one for 1-50 HP; outside that the middle of the standard's band."""
    if not rated_kw or rated_kw <= 0 or not avg_kw or avg_kw <= 0:
        return 0.0
    eff = efficiency_for_hp(rated_kw / KW_PER_HP)
    if eff is None:
        eff = (settings.MOTOR_EFFICIENCY_MIN + settings.MOTOR_EFFICIENCY_MAX) / 2
    return avg_kw * eff / rated_kw


def expected_power_range(rated_kw, avg_kw=None):
    """(lowest, highest) expected input kW: rated_kw x load / efficiency, at 90 % and 80 % efficiency.
    The load is the machine's average load when its average running kW is given, else full load."""
    load = 1.0 if avg_kw is None else average_load_fraction(avg_kw, rated_kw)
    return rated_kw * load / settings.MOTOR_EFFICIENCY_MAX, rated_kw * load / settings.MOTOR_EFFICIENCY_MIN


def expected_energy_range(energy_kwh, runtime_hours, rated_kw):
    """(lowest, highest) expected kWh for the hours run, at the average load seen over those hours."""
    if not rated_kw or rated_kw <= 0 or runtime_hours <= 0:
        return 0.0, 0.0
    low, high = expected_power_range(rated_kw, energy_kwh / runtime_hours)
    return low * runtime_hours, high * runtime_hours


def energy_vs_standard(energy_kwh, runtime_hours, rated_kw):
    if runtime_hours <= 0:
        return "NO_RUN"
    if runtime_hours * 3600 < settings.STANDARD_MIN_RUN_SEC:
        return "INSUFFICIENT"  # too little running time for a fair comparison
    if not rated_kw or rated_kw <= 0:
        return None
    low, high = expected_energy_range(energy_kwh, runtime_hours, rated_kw)
    # A tiny tolerance, so a motor sitting exactly on an edge of the range (80 % efficiency
    # for motors up to 5 HP) is not pushed outside it by rounding.
    if energy_kwh < low * (1 - 1e-6):
        return "BELOW_RANGE"
    if energy_kwh > high * (1 + 1e-6):
        return "ABOVE_RANGE"
    return "WITHIN_RANGE"


def load_factor(energy_kwh, peak, hours):
    if hours > 0 and peak > 0:
        return min(energy_kwh / (peak * hours) * 100, 100.0)
    return 0.0


# ---------------------------------------------------------------- reading check


def power_triangle_ok(kw, kvar, kva):
    """kVA should be close to sqrt(kW^2 + kVAr^2). Not meaningful below 1 kVA."""
    if kva is None or kva < 1.0:
        return None
    expected = math.hypot(kw or 0.0, kvar or 0.0)
    return abs(kva - expected) <= 0.1 * kva


# ---------------------------------------------------------------- the view for the website


def _fresh(c, now_local):
    """The counters as of `now`: a period whose date has passed reads as zero."""
    keys = period_keys(now_local)
    runtime, energy = {}, {}
    for p in PERIODS:
        stale = p != "total" and c["keys"].get(p) != keys[p]
        runtime[p] = 0.0 if stale else c["runtime"][p]
        energy[p] = 0.0 if stale else c["energy"][p]
    return runtime, energy


def periods_view(c, rated_kw, now, with_standard=True):
    """Per-period figures. Every machine gets running time and energy; the load factor and the
    industrial-standard range apply to motors only (a colour sorter is not a motor load)."""
    runtime, energy = _fresh(c, timezone.localtime(now))
    peak, _ = peak_kw(c)
    out = {}
    for p in PERIODS:
        hours = runtime[p] / 3600
        low, high = expected_energy_range(energy[p], hours, rated_kw)
        row = {"runSec": int(runtime[p]), "energyKwh": round(energy[p], 3)}
        if with_standard:
            row.update(
                loadFactor=round(load_factor(energy[p], peak, hours), 1),
                expectedMinKwh=round(low, 2) if rated_kw else None,
                expectedMaxKwh=round(high, 2) if rated_kw else None,
                standard=energy_vs_standard(energy[p], hours, rated_kw),
            )
        out[p] = row
    return out


# ---------------------------------------------------------------- past periods


def past_periods(rows, now, rated_kw, with_standard=True, peak=0.0):
    """Yesterday and the last 7 production days, summed from the hourly reports.
    Energy is the running energy, matching the live periods."""
    from datetime import timedelta

    from apps.common.timeutil import shift_date

    today = shift_date(now)
    acc = {
        "yesterday": dict(run=0.0, kwh=0.0, pf=0.0, pfn=0),
        "last7": dict(run=0.0, kwh=0.0, pf=0.0, pfn=0),
    }
    for r in rows:
        day = shift_date(r.hour)
        keys = []
        if day == today - timedelta(days=1):
            keys.append("yesterday")
        if today - timedelta(days=6) <= day <= today:
            keys.append("last7")
        for k in keys:
            a = acc[k]
            a["run"] += r.run_seconds
            a["kwh"] += r.run_kwh
            a["pf"] += r.sum_pf
            a["pfn"] += r.pf_samples
    out = {}
    for k, a in acc.items():
        hours = a["run"] / 3600
        low, high = expected_energy_range(a["kwh"], hours, rated_kw)
        row = {
            "runSec": int(a["run"]),
            "energyKwh": round(a["kwh"], 3),
            "avgPf": round(a["pf"] / a["pfn"], 3) if a["pfn"] else None,
        }
        if with_standard:
            row.update(
                loadFactor=round(load_factor(a["kwh"], peak, hours), 1),
                expectedMinKwh=round(low, 2) if rated_kw else None,
                expectedMaxKwh=round(high, 2) if rated_kw else None,
                standard=energy_vs_standard(a["kwh"], hours, rated_kw),
            )
        out[k] = row
    return out

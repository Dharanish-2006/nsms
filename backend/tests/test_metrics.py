"""Smart-milling calculations, checked against the worked examples in the guide."""
from datetime import datetime

import pytest
from django.utils import timezone

from apps.telemetry import metrics

IST = timezone.get_current_timezone()


def ts(y, mo, d, h=0, mi=0, s=0):
    return datetime(y, mo, d, h, mi, s, tzinfo=IST).timestamp()


def test_format_runtime():
    assert metrics.format_runtime(59) == "0:00:00"
    assert metrics.format_runtime(120) == "0:00:02"
    assert metrics.format_runtime(3600 * 5 + 60 * 7) == "0:05:07"
    assert metrics.format_runtime(86400 + 3600 * 2 + 180) == "1:02:03"
    assert metrics.format_runtime(-5) == "0:00:00"


def test_midnight_split_credits_each_day():
    c = metrics.new_calc()
    start, end = ts(2026, 12, 6, 23, 59, 45), ts(2026, 12, 7, 0, 0, 15)
    metrics.roll_periods(c, datetime.fromtimestamp(start, tz=IST))
    metrics.add_running_time(c, start, end)
    assert c["runtime"]["total"] == pytest.approx(30)
    assert c["runtime"]["today"] == pytest.approx(15)  # only the part after midnight


def test_expected_range_follows_the_average_load_not_full_load():
    full_low, full_high = metrics.expected_power_range(7.46)  # 10 HP sheller at full load
    assert (round(full_low * 6, 2), round(full_high * 6, 2)) == (49.73, 55.95)
    # 42 kWh in 6 h = 7 kW = 79.8 % load (85 % assumed efficiency): 7.46 x 0.798 / 0.90 .. / 0.80
    low, high = metrics.expected_energy_range(42.0, 6, 7.46)
    assert low == pytest.approx(39.667, abs=0.01) and high == pytest.approx(44.625, abs=0.01)
    assert low < full_low * 6 and high < full_high * 6
    assert metrics.energy_vs_standard(42.0, 6, 7.46) == "WITHIN_RANGE"
    assert metrics.energy_vs_standard(0, 0, 7.46) == "NO_RUN"
    # 3 HP paddy cleaner (80 % efficiency) sits exactly on the top edge: still within range
    assert metrics.energy_vs_standard(0.404, 2.033, 2.237) == "WITHIN_RANGE"
    # a lightly loaded machine is judged against its own load, so the range shrinks with it
    low_l, high_l = metrics.expected_energy_range(12.0, 6, 7.46)
    assert high_l < low
    # no rating, no range; above 50 HP the band's middle efficiency is used (still sensible)
    assert metrics.expected_energy_range(10, 2, 0) == (0.0, 0.0)
    low75, high75 = metrics.expected_energy_range(300.0, 6, 55.95)
    assert low75 < 300.0 < high75


def test_load_factor():
    assert metrics.load_factor(42.0, 8.1, 6) == pytest.approx(86.42, abs=0.01)
    assert metrics.load_factor(10.5, 8.1, 6) == pytest.approx(21.60, abs=0.01)
    assert metrics.load_factor(500, 8.1, 6) == 100.0
    assert metrics.load_factor(5, 0, 6) == 0.0


def test_power_triangle():
    assert metrics.power_triangle_ok(6.5, 3.6, 7.43) is True
    assert metrics.power_triangle_ok(6.5, 3.6, 12.0) is False
    assert metrics.power_triangle_ok(0.2, 0.1, 0.3) is None  # too small to judge


def test_on_off_are_confirmed_by_time_with_hysteresis(settings):
    settings.ON_CONFIRM_READINGS = 2
    settings.OFF_CONFIRM_READINGS = 2
    settings.ON_CONFIRM_SEC = 30
    settings.OFF_CONFIRM_SEC = 30
    c = metrics.new_calc()
    t = ts(2026, 12, 7, 10)
    metrics.run_on_off(c, 5.0, t, 0.1)
    metrics.run_on_off(c, 5.0, t + 10, 0.1)
    assert not c["running"]  # two readings, but only 10 s
    metrics.run_on_off(c, 5.0, t + 35, 0.1)
    assert c["running"] and c["run_start"] == t  # ON time is the first reading
    metrics.run_on_off(c, 0.09, t + 40, 0.1)  # inside the 0.08-0.1 band: stays on
    metrics.run_on_off(c, 0.09, t + 80, 0.1)
    assert c["running"]
    metrics.run_on_off(c, 0.0, t + 100, 0.1)
    metrics.run_on_off(c, 0.0, t + 110, 0.1)
    assert c["running"]  # OFF not yet held for 30 s
    metrics.run_on_off(c, 0.0, t + 135, 0.1)
    assert not c["running"] and c["last_off"] == t + 100  # OFF time is the first low reading


def test_a_minute_cadence_still_confirms_on_the_second_reading(settings):
    settings.ON_CONFIRM_READINGS = 2
    settings.ON_CONFIRM_SEC = 30
    c = metrics.new_calc()
    t = ts(2026, 12, 7, 10)
    metrics.run_on_off(c, 5.0, t, 0.1)
    credited = metrics.run_on_off(c, 5.0, t + 60, 0.1)
    assert c["running"] and credited == 60


def test_a_missed_minute_is_still_counted_as_running(settings):
    c = metrics.new_calc()
    t = ts(2026, 12, 7, 10)
    c["running"], c["run_start"], c["last_ts"] = True, t, t
    assert metrics.run_on_off(c, 5.0, t + 120, 0.1) == 120  # one reading missed
    assert metrics.run_on_off(c, 5.0, t + 120 + 400, 0.1) == 0  # an outage is not running time


def test_energy_counts_only_while_running_but_is_always_returned():
    c = metrics.new_calc()
    t = ts(2026, 12, 7, 10)
    metrics.update_energy(c, 100.0, t, 0, 0, 7.46, True, count=False)
    idle = metrics.update_energy(c, 100.4, t + 60, 0, 0, 7.46, True, count=False)
    assert idle == pytest.approx(0.4) and c["energy"]["today"] == 0  # idle: reported, not counted
    ran = metrics.update_energy(c, 100.9, t + 120, 6, 6, 7.46, True, count=True)
    assert ran == pytest.approx(0.5) and c["energy"]["today"] == pytest.approx(0.5)


def test_short_runs_get_no_verdict(settings):
    settings.STANDARD_MIN_RUN_SEC = 600
    assert metrics.energy_vs_standard(0.01, 15 / 3600, 7.46) == "INSUFFICIENT"
    assert metrics.energy_vs_standard(0.5, 0.2, 7.46) != "INSUFFICIENT"  # 12 minutes


def test_peak_demand_is_a_window_average_and_never_falls():
    c = metrics.new_calc()
    t = ts(2026, 12, 7, 10)
    for i, kw in enumerate([2, 4, 6]):
        metrics.update_max_demand(c, kw, t + i * 60)
    peak = metrics.update_max_demand(c, 0, t + 3 * 60)
    assert peak == pytest.approx(4.0)
    metrics.update_max_demand(c, 0, t + 4000)
    assert metrics.peak_kw(c) == (pytest.approx(4.0), "SOFTWARE")
    c["demand_meter"] = 8.1
    assert metrics.peak_kw(c) == (8.1, "METER")


def test_sorter_periods_have_runtime_and_energy_only():
    c = metrics.new_calc()
    c["runtime"] = {"today": 3600, "week": 3600, "month": 3600, "total": 3600}
    c["energy"] = {"today": 2.5, "week": 2.5, "month": 2.5, "total": 2.5}
    c["keys"] = metrics.period_keys(timezone.localtime())
    row = metrics.periods_view(c, 0, timezone.now(), with_standard=False)["today"]
    assert row == {"runSec": 3600, "energyKwh": 2.5}


def test_production_day_runs_06_to_06(settings):
    settings.DAY_START_HOUR = 6
    from apps.common.timeutil import shift_date

    before = datetime(2026, 12, 7, 5, 59, tzinfo=IST)
    after = datetime(2026, 12, 7, 6, 0, tzinfo=IST)
    assert metrics.period_keys(before)["today"] == "2026-12-06"
    assert metrics.period_keys(after)["today"] == "2026-12-07"
    assert shift_date(before).isoformat() == "2026-12-06"


def test_runtime_is_split_at_06_00_not_midnight(settings):
    settings.DAY_START_HOUR = 6
    c = metrics.new_calc()
    start, end = ts(2026, 12, 7, 5, 59, 45), ts(2026, 12, 7, 6, 0, 15)
    metrics.roll_periods(c, datetime.fromtimestamp(start, tz=IST))
    metrics.add_running_time(c, start, end)
    assert c["runtime"]["total"] == pytest.approx(30)
    assert c["runtime"]["today"] == pytest.approx(15)  # only the part after 06:00
    # midnight is no longer a boundary
    c2 = metrics.new_calc()
    s2, e2 = ts(2026, 12, 7, 23, 59, 45), ts(2026, 12, 8, 0, 0, 15)
    metrics.roll_periods(c2, datetime.fromtimestamp(s2, tz=IST))
    metrics.add_running_time(c2, s2, e2)
    assert c2["runtime"]["today"] == pytest.approx(30)


def test_rebase_today_recounts_from_the_day_start(settings, db, gateway, machines):
    from django.core.management import call_command
    from apps.common.timeutil import local_day_start
    from apps.telemetry.models import HourlyReport, MachineState

    settings.DAY_START_HOUR = 6
    now = timezone.now()
    start = local_day_start(now)
    m = machines["sheller-1"]
    HourlyReport.objects.create(machine=m, hour=start - timezone.timedelta(hours=2), run_seconds=3000, kwh=9)
    HourlyReport.objects.create(machine=m, hour=start, run_seconds=3000, kwh=4)
    state = MachineState.objects.create(machine=m, last_ts=now)
    c = metrics.new_calc()
    c["runtime"]["today"] = 6000.0
    state.calc = c
    state.save()
    call_command("rebase_today", "--yes")
    state.refresh_from_db()
    assert state.calc["runtime"]["today"] == 3000 and state.today_sec == 3000
    assert state.calc["energy"]["today"] == 4


def test_colour_sorter_does_not_accept_hp(db, gateway, machines):
    from apps.common.errors import ApiError
    from apps.telemetry.views import apply_machine_edit

    m = machines["sheller-1"]
    m.rated_kw = 7.46
    m.save()
    with pytest.raises(ApiError):
        apply_machine_edit(m, {"type": "sortex", "ratedKw": 5.0})
    m.refresh_from_db()
    m = apply_machine_edit(m, {"type": "sortex"})  # switching type clears any HP
    assert m.rated_kw == 0


def test_yesterday_and_last7_come_from_hourly_reports(settings):
    from datetime import datetime, timedelta

    from django.utils import timezone

    from apps.telemetry import metrics

    settings.DAY_START_HOUR = 6
    now = timezone.make_aware(datetime(2026, 12, 10, 10, 0))

    class Row:
        def __init__(self, hour, run_seconds, run_kwh, sum_pf, pf_samples):
            self.hour, self.run_seconds, self.run_kwh = hour, run_seconds, run_kwh
            self.sum_pf, self.pf_samples = sum_pf, pf_samples

    h = lambda d, hr: timezone.make_aware(datetime(2026, 12, d, hr))  # noqa: E731
    rows = [
        Row(h(9, 8), 3600, 10.0, 18.0, 20),  # yesterday (production day of 9 Dec)
        Row(h(9, 9), 1800, 5.0, 9.0, 10),
        Row(h(10, 7), 3600, 8.0, 9.0, 10),  # today
        Row(h(9, 5), 3600, 7.0, 9.0, 10),  # 05:00 on 9 Dec belongs to 8 Dec
        Row(h(3, 12), 3600, 99.0, 9.0, 10),  # outside the 7 days
    ]
    p = metrics.past_periods(rows, now, rated_kw=7.5, with_standard=True, peak=10.0)
    assert p["yesterday"]["runSec"] == 5400
    assert p["yesterday"]["energyKwh"] == 15.0
    assert p["yesterday"]["avgPf"] == 0.9
    assert p["last7"]["runSec"] == 5400 + 3600 + 3600
    assert p["last7"]["energyKwh"] == 15.0 + 8.0 + 7.0
    assert p["yesterday"]["standard"] in {"BELOW_RANGE", "WITHIN_RANGE", "ABOVE_RANGE"}

    sortex = metrics.past_periods(rows, now, rated_kw=0, with_standard=False)
    assert set(sortex["yesterday"]) == {"runSec", "energyKwh", "avgPf"}


def test_load_band_classification_and_peak_kva_fallback():
    # 10 HP motor => 7.457 kW, eff 0.85
    assert metrics.classify_load_band(0.8, 7.457) == "idle"  # 9 % load
    assert metrics.classify_load_band(3.0, 7.457) == "underload"  # 34 %
    assert metrics.classify_load_band(6.0, 7.457) == "underload"  # 68 %
    assert metrics.classify_load_band(7.0, 7.457) == "optimal"  # 80 %
    assert metrics.classify_load_band(7.5, 7.457) == "optimal"  # 85 %
    assert metrics.classify_load_band(8.2, 7.457) == "overload"  # above 90 %
    # > 50 HP motor falls back to kw / rated_kw * 100
    assert metrics.load_pct(30.0, 60.0) == pytest.approx(50.0)

    c = metrics.new_calc()
    t = ts(2026, 12, 7, 10)
    for i, kva in enumerate([10.0, 14.0, 12.0]):
        metrics.update_max_kva_demand(c, kva, t + i * 60)
    assert metrics.peak_kva(c) == (pytest.approx(12.0), "SOFTWARE")
    c["demand_kva_meter"] = 18.5
    assert metrics.peak_kva(c) == (18.5, "METER")

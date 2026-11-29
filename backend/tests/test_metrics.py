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


def test_expected_range_and_verdicts():
    low, high = metrics.expected_power_range(7.46)  # 10 HP sheller
    assert (round(low * 6, 2), round(high * 6, 2)) == (49.73, 55.95)
    assert metrics.energy_vs_standard(42.0, 6, 7.46) == "BELOW_RANGE"
    assert metrics.energy_vs_standard(50.0, 6, 7.46) == "WITHIN_RANGE"
    assert metrics.energy_vs_standard(60.0, 6, 7.46) == "ABOVE_RANGE"
    assert metrics.energy_vs_standard(0, 0, 7.46) == "NO_RUN"


def test_load_factor():
    assert metrics.load_factor(42.0, 8.1, 6) == pytest.approx(86.42, abs=0.01)
    assert metrics.load_factor(10.5, 8.1, 6) == pytest.approx(21.60, abs=0.01)
    assert metrics.load_factor(500, 8.1, 6) == 100.0
    assert metrics.load_factor(5, 0, 6) == 0.0


def test_power_triangle():
    assert metrics.power_triangle_ok(6.5, 3.6, 7.43) is True
    assert metrics.power_triangle_ok(6.5, 3.6, 12.0) is False
    assert metrics.power_triangle_ok(0.2, 0.1, 0.3) is None  # too small to judge


def test_on_needs_confirmation_and_off_uses_hysteresis(settings):
    settings.ON_CONFIRM_READINGS = 2
    settings.OFF_CONFIRM_READINGS = 2
    c = metrics.new_calc()
    t = ts(2026, 12, 7, 10)
    metrics.run_on_off(c, 5.0, t, 0.1)
    assert not c["running"]  # one reading is not enough
    metrics.run_on_off(c, 5.0, t + 5, 0.1)
    assert c["running"]
    metrics.run_on_off(c, 0.09, t + 10, 0.1)  # between 0.08 and 0.1: stays on
    metrics.run_on_off(c, 0.09, t + 15, 0.1)
    assert c["running"]
    metrics.run_on_off(c, 0.0, t + 20, 0.1)
    assert c["running"]
    metrics.run_on_off(c, 0.0, t + 25, 0.1)
    assert not c["running"]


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

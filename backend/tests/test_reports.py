from datetime import timedelta

import pytest
from django.db.models import F
from django.utils import timezone

from apps.telemetry.consolidate import consolidate_day
from apps.telemetry.models import DailyReport
from apps.telemetry.management.commands.run_maintenance import run_once
from apps.telemetry.models import Reading

from .conftest import push

pytestmark = pytest.mark.django_db


def ms(dt):
    return int(dt.timestamp() * 1000)


def feed(anon, gateway, meter="1", start=None, minutes=10, kw=24.0, pf=0.9, kwh0=500.0):
    start = start or timezone.now() - timedelta(minutes=minutes + 1)
    rows = [
        {"meterId": meter, "ts": ms(start + timedelta(minutes=i)), "kw": kw, "pf": pf,
         "kwh": kwh0 + kw * i / 60}
        for i in range(minutes + 1)
    ]  # fmt: skip
    assert push(anon, gateway, rows).status_code == 202
    return kw * minutes / 60


def test_usage_sums_consumed_and_running_energy(anon, owner_client, gateway, machines):
    expected = feed(anon, gateway)
    r = owner_client.get("/api/machines/usage?range=week")
    assert r.status_code == 200
    assert r.json()["consumedKwh"] == pytest.approx(expected, abs=0.1)
    assert r.json()["actualKwh"] == pytest.approx(expected, abs=0.1)
    assert owner_client.get("/api/machines/usage?range=month&plant=Plant 1").json()["consumedKwh"] > 0
    assert owner_client.get("/api/machines/usage?range=month&plant=Nowhere").json() == {"consumedKwh": 0, "actualKwh": 0}
    r = owner_client.get("/api/machines/usage?range=year")
    assert r.status_code == 422 and r.json()["code"] == "validation"


def test_idle_draw_counts_as_consumed_but_not_actual(anon, owner_client, gateway, machines):
    t = timezone.now() - timedelta(minutes=10)
    rows = []
    for i in range(11):
        rows.append({"meterId": "1", "ts": ms(t + timedelta(minutes=i)), "kw": 0.3, "on": False, "kwh": 10 + 0.3 * i / 60})
    push(anon, gateway, rows)
    body = owner_client.get("/api/machines/usage?range=week").json()
    assert body["consumedKwh"] > 0 and body["actualKwh"] == 0


def test_trend_returns_oldest_first_buckets(anon, owner_client, gateway, machines):
    feed(anon, gateway, minutes=30, pf=0.91)
    r = owner_client.get("/api/machines/sheller-1/trend?hours=1")
    assert r.status_code == 200
    points = r.json()
    assert len(points) >= 2
    assert [p["t"] for p in points] == sorted(p["t"] for p in points)
    assert set(points[0]) == {"t", "pf", "current", "kw"}
    assert points[0]["pf"] == pytest.approx(0.91, abs=0.001) and points[0]["kw"] == pytest.approx(24, abs=0.01)
    assert owner_client.get("/api/machines/sheller-1/trend?hours=0").status_code == 422
    assert owner_client.get("/api/machines/sheller-1/trend?hours=999").status_code == 422
    assert owner_client.get("/api/machines/nope/trend").status_code == 404


def test_daily_report_is_consolidated_into_the_database(anon, owner_client, gateway, machines):
    expected = feed(anon, gateway, kw=30, pf=0.92)
    r = owner_client.get("/api/reports/daily")
    assert r.status_code == 200
    body = r.json()
    assert body["date"] == timezone.localdate().isoformat()
    row = next(m for m in body["machines"] if m["machineId"] == "sheller-1")
    assert row["kwh"] == pytest.approx(expected, abs=0.1)
    assert row["avgPf"] == pytest.approx(0.92, abs=0.001)
    assert row["maxKw"] == 30 and row["runSeconds"] == 600
    idle = next(m for m in body["machines"] if m["machineId"] == "whitener-2")
    assert idle["kwh"] == 0 and idle["avgPf"] is None

    consolidate_day(timezone.localdate())
    consolidate_day(timezone.localdate())
    assert DailyReport.objects.filter(machine_id="sheller-1", date=timezone.localdate()).count() == 1

    assert owner_client.get("/api/reports/daily?date=2999-01-01").status_code == 422
    assert owner_client.get("/api/reports/daily?date=garbage").status_code == 422


def test_maintenance_prunes_old_raw_readings_but_keeps_reports(anon, gateway, machines, settings):
    settings.RAW_RETENTION_DAYS = 7
    feed(anon, gateway)
    Reading.objects.update(ts=F("ts") - timedelta(days=30))
    rows, pruned, _ = run_once()
    assert pruned > 0 and Reading.objects.count() == 0
    assert DailyReport.objects.filter(machine_id="sheller-1").exists()


def test_machine_summary_matches_ingested_energy(anon, owner_client, gateway, machines):
    expected = feed(anon, gateway, kw=24.0, pf=0.9)
    r = owner_client.get("/api/machines/sheller-1/summary?hours=12")
    assert r.status_code == 200
    body = r.json()
    assert body["kwh"] == pytest.approx(expected, abs=0.1)
    assert body["runKwh"] == pytest.approx(expected, abs=0.1)
    assert body["runSeconds"] == pytest.approx(600, abs=120)
    assert body["avgPf"] == pytest.approx(0.9, abs=0.01)
    assert body["avgLoadFactor"] == pytest.approx(24.0 / machines["sheller-1"].rated_kw * 100, abs=0.5)
    assert owner_client.get("/api/machines/sheller-1/summary?hours=5").status_code == 422
    assert owner_client.get("/api/machines/nope/summary?hours=12").status_code == 404


def test_today_run_kwh_is_in_the_machine_payload(anon, owner_client, gateway, machines):
    feed(anon, gateway, kw=24.0)
    m = next(x for x in owner_client.get("/api/machines").json()["machines"] if x["id"] == "sheller-1")
    assert m["todayRunKwh"] == pytest.approx(4.0, abs=0.2)
    assert owner_client.get("/api/machines/usage?range=day").status_code == 200


def test_machine_payload_carries_idle_time_and_average_kva_for_the_dashboard(
    anon, owner_client, gateway, machines
):
    feed(anon, gateway, kw=24.0)
    rows = owner_client.get("/api/machines").json()["machines"]
    m = next(x for x in rows if x["id"] == "sheller-1")
    assert isinstance(m["todayIdleSec"], int) and m["todayIdleSec"] >= 0
    assert m["todayAvgKva"] is None or m["todayAvgKva"] > 0
    assert all("todayIdleSec" in x and "todayAvgKva" in x for x in rows)


def test_reports_analytics_covers_idle_problems_load_energy_and_kva(
    anon, owner_client, gateway, machines, pf_threshold, operator
):
    # Sheller (36 kW) runs at low load (4 kW -> ~12% -> idle), plus a normal 24 kW run
    t0 = timezone.now() - timedelta(minutes=25)
    rows = []
    for i in range(11):
        rows.append(
            {
                "meterId": "1",
                "ts": ms(t0 + timedelta(minutes=i)),
                "kw": 4.0,
                "pf": 0.94,
                "kva": 4.26,
                "kwh": 100.0 + 4.0 * i / 60,
            }
        )
    # Sortex runs too: should never produce motor load bands, kVA demand, or PF problems
    rows.append({"meterId": "4", "ts": ms(t0), "kw": 12.0, "pf": 0.70, "kva": 17.1, "kwh": 50.0})
    rows.append({"meterId": "4", "ts": ms(t0 + timedelta(minutes=5)), "kw": 12.0, "pf": 0.70, "kva": 17.1, "kwh": 51.0})
    assert push(anon, gateway, rows).status_code == 202

    # Whitener 2 (22 kW) breaches the low-PF limit, recovers, then breaches it again.
    for i, pf in enumerate([0.75, 0.95, 0.75]):
        assert (
            push(
                anon,
                gateway,
                [
                    {
                        "meterId": "3",
                        "ts": ms(t0 + timedelta(minutes=i * 2)),
                        "kw": 15.0,
                        "pf": pf,
                        "kva": round(15.0 / pf, 2),
                        "kwh": 200.0 + i * 0.5,
                    }
                ],
            ).status_code
            == 202
        )

    r = owner_client.get("/api/reports/analytics?range=today&machineId=sheller-1")
    assert r.status_code == 200
    body = r.json()
    assert body["range"] == "today"
    assert len(body["machines"]) == 3

    sheller = next(m for m in body["machines"] if m["machineId"] == "sheller-1")
    assert sheller["idleSec"] >= 500
    assert sheller["idlePct"] > 50
    assert sheller["idleKwh"] > 0
    assert sheller["loadBands"]["available"] is True
    assert sheller["loadBands"]["idleSec"] == sheller["idleSec"]
    assert sheller["peakDemandKva"] > 0
    assert sheller["demandKvaSource"] == "SOFTWARE"
    assert sheller["avgPf"] is None or 0 < sheller["avgPf"] <= 1  # power factor for the period
    assert sheller["kwh"] == sheller["runKwh"]  # same energy figure as the report cards
    assert body["totals"]["totalKwh"] == pytest.approx(sum(m["runKwh"] for m in body["machines"]), abs=0.05)

    whitener = next(m for m in body["machines"] if m["machineId"] == "whitener-2")
    assert whitener["problemCount"] == 2
    assert whitener["problemCounts"]["powerFactor"] == 2

    sortex = next(m for m in body["machines"] if m["machineId"] == "sortex-1")
    assert sortex["problemCount"] == 0
    assert sortex["peakDemandKva"] is None
    assert sortex["loadBands"]["available"] is False

    assert body["selectedMachine"]["machineId"] == "sheller-1"
    assert len(body["selectedMachine"]["kvaDemand"]["series"]) >= 1
    assert body["totals"]["totalProblems"] == 2

    # All 4 ranges succeed and invalid range returns 422
    for rng in ("yesterday", "last7", "month"):
        assert owner_client.get(f"/api/reports/analytics?range={rng}").status_code == 200
    assert owner_client.get("/api/reports/analytics?range=bogus").status_code == 422


def _last_month_hours(machine, hours, kw):
    from apps.common.timeutil import day_start_at, shift_date
    from apps.telemetry.models import HourlyReport
    from apps.plants.models import ConnectionPeriod

    today = shift_date(timezone.localtime(timezone.now()))
    first_prev = (today.replace(day=1) - timedelta(days=1)).replace(day=1)
    start = day_start_at(first_prev)
    ConnectionPeriod.objects.update(start=start - timedelta(days=5))
    for i in range(hours):
        HourlyReport.objects.create(
            machine=machine, hour=start + timedelta(hours=i + 1), run_seconds=3600, run_kwh=kw, kwh=kw
        )
    HourlyReport.objects.create(  # this month: must not be counted
        machine=machine, hour=day_start_at(today.replace(day=1)) + timedelta(hours=1), run_seconds=3600, run_kwh=99, kwh=99
    )


def test_forecast_inputs_use_last_calendar_month_and_motors_only(owner_client, machines):
    from apps.telemetry import metrics

    sheller = machines["sheller-1"]  # 36 kW rated
    _last_month_hours(sheller, hours=10, kw=18.0)
    r = owner_client.get("/api/reports/forecast")
    assert r.status_code == 200
    body = r.json()
    assert [m["machineName"] for m in body["machines"]] == ["Sheller"]
    row = body["machines"][0]
    assert row["runHours"] == 10 and row["avgRunKw"] == 18.0
    assert row["avgLoadPct"] == pytest.approx(round(metrics.load_pct(18.0, 36), 1))
    assert "expectedMinKw" not in row  # the page works the range out itself
    assert body["period"]["label"]
    # The others are explained, and the colour sorter is simply not a motor.
    assert {u["machineName"] for u in body["unavailable"]} == {"Whitener 2"}
    assert body["unavailable"][0]["reason"] == "It did not run in this period."


def test_forecast_needs_a_signed_in_owner_and_respects_plant(anon, owner_client, admin_client, machines):
    assert anon.get("/api/reports/forecast").status_code in (401, 403)
    assert admin_client.get("/api/reports/forecast").status_code == 403
    r = owner_client.get("/api/reports/forecast?plant=Nowhere").json()
    assert r["machines"] == [] and r["unavailable"] == []


def test_forecast_can_use_the_last_seven_days(owner_client, machines):
    from apps.common.timeutil import day_start_at, shift_date
    from apps.telemetry.models import HourlyReport

    sheller = machines["sheller-1"]
    today = shift_date(timezone.localtime(timezone.now()))
    start = day_start_at(today - timedelta(days=3))
    for i in range(4):
        HourlyReport.objects.create(machine=sheller, hour=start + timedelta(hours=i), run_seconds=3600, run_kwh=12.0, kwh=12.0)
    body = owner_client.get("/api/reports/forecast?range=last7").json()
    assert body["period"]["label"] == "Last 7 days"
    assert [m["machineName"] for m in body["machines"]] == ["Sheller"]
    assert body["machines"][0]["runHours"] == 4 and body["machines"][0]["avgRunKw"] == 12.0
    # nothing ran in last calendar month, so that range has no machines
    assert owner_client.get("/api/reports/forecast?range=month").json()["machines"] == []
    assert body["lastRunAt"] is not None
    assert owner_client.get("/api/reports/forecast?range=year").status_code == 422


def test_analytics_counts_switch_on_and_off(owner_client, machines):
    from apps.common.timeutil import local_hour_start
    from apps.plants.models import ConnectionPeriod
    from apps.telemetry.models import HourlyReport

    sheller = machines["sheller-1"]
    now = timezone.localtime(timezone.now())
    ConnectionPeriod.objects.update(start=now - timedelta(days=40))
    HourlyReport.objects.create(
        machine=sheller, hour=local_hour_start(now), run_seconds=60, starts=2, stops=1
    )
    rows = owner_client.get("/api/reports/analytics?range=today").json()["machines"]
    row = next(r for r in rows if r["machineId"] == sheller.pk)
    assert row["switchOns"] == 2 and row["switchOffs"] == 1


def _timeline_setup(machines):
    from apps.common.timeutil import day_start_at, shift_date
    from apps.plants.models import ConnectionPeriod

    now = timezone.now()
    ConnectionPeriod.objects.update(start=now - timedelta(days=40))
    return machines["sheller-1"], day_start_at(shift_date(now)), now


def _reading(machine, ts, on):
    Reading.objects.create(machine=machine, ts=ts, on=on, kw=10 if on else 0, kva=0, kvar=0, current=0)


def test_timeline_returns_real_run_stretches_with_start_and_stop(owner_client, machines):
    sheller, day0, _ = _timeline_setup(machines)
    # Running 07:00 to 07:30, stopped, then running 10:00 to 10:10, one reading a minute.
    for minute in range(0, 260):
        _reading(sheller, day0 + timedelta(minutes=minute), 60 <= minute < 90 or 240 <= minute < 250)
    tl = owner_client.get("/api/reports/timeline?date=" + timezone.localtime(day0 - timedelta(hours=0)).date().isoformat()).json()
    row = next(r for r in tl["machines"] if r["machineId"] == sheller.pk)
    assert tl["exact"] is True and len(tl["hours"]) == 24 and len(row["hourRunSec"]) == 24
    assert [(x["startMs"], x["endMs"]) for x in row["stretches"]] == [
        (int((day0 + timedelta(minutes=60)).timestamp() * 1000), int((day0 + timedelta(minutes=90)).timestamp() * 1000)),
        (int((day0 + timedelta(minutes=240)).timestamp() * 1000), int((day0 + timedelta(minutes=250)).timestamp() * 1000)),
    ]


def test_timeline_carries_a_running_machine_in_from_before_the_day(owner_client, machines):
    sheller, day0, _ = _timeline_setup(machines)
    _reading(sheller, day0 - timedelta(seconds=30), True)
    _reading(sheller, day0 + timedelta(seconds=30), True)
    _reading(sheller, day0 + timedelta(minutes=20), False)
    tl = owner_client.get("/api/reports/timeline").json()
    row = next(r for r in tl["machines"] if r["machineId"] == sheller.pk)
    assert row["stretches"][0]["startMs"] == int(day0.timestamp() * 1000)


def test_timeline_falls_back_to_hourly_seconds_without_raw_readings(owner_client, machines):
    from apps.telemetry.models import HourlyReport

    sheller, day0, _ = _timeline_setup(machines)
    HourlyReport.objects.create(machine=sheller, hour=day0, run_seconds=1800)
    tl = owner_client.get("/api/reports/timeline").json()
    row = next(r for r in tl["machines"] if r["machineId"] == sheller.pk)
    assert tl["exact"] is False and row["stretches"] == [] and row["hourRunSec"][0] == 1800


def test_timeline_rejects_a_future_or_bad_date_and_needs_an_owner(anon, owner_client, machines):
    assert owner_client.get("/api/reports/timeline?date=2999-01-01").status_code == 422
    assert owner_client.get("/api/reports/timeline?date=nope").status_code == 422
    assert anon.get("/api/reports/timeline").status_code in (401, 403)


def test_timeline_marks_a_fresh_running_stretch_ongoing_and_cuts_one_at_a_data_gap(owner_client, machines):
    sheller, day0, now = _timeline_setup(machines)
    for sec in range(0, 300, 30):  # running right up to now
        _reading(sheller, max(day0, now - timedelta(seconds=300 - sec)), True)
    tl = owner_client.get("/api/reports/timeline").json()
    row = next(r for r in tl["machines"] if r["machineId"] == sheller.pk)
    assert row["stretches"][-1]["ongoing"] is True
    assert row["stretches"][-1]["endMs"] <= tl["nowMs"]

    from apps.telemetry.models import Reading

    Reading.objects.filter(machine=sheller).delete()
    _reading(sheller, day0 + timedelta(minutes=10), True)
    _reading(sheller, day0 + timedelta(minutes=10, seconds=30), True)  # then silence
    row = next(r for r in owner_client.get("/api/reports/timeline").json()["machines"] if r["machineId"] == sheller.pk)
    assert row["stretches"] and row["stretches"][-1]["ongoing"] is False
    assert row["stretches"][-1]["endMs"] - row["stretches"][-1]["startMs"] <= 60000

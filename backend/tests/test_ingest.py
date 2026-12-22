from datetime import timedelta

import pytest
from django.db.models import Sum
from django.utils import timezone

from apps.plants.models import Machine
from apps.alerts.models import Alert, PhoneNumber, Threshold
from apps.common import sms
from apps.telemetry.models import HourlyReport, MachineState, Reading

from .conftest import push

pytestmark = pytest.mark.django_db


def ms(dt):
    return int(dt.timestamp() * 1000)


def reading(meter, t, kw=20.0, pf=0.93, kwh=None, **extra):
    body = {"meterId": meter, "ts": ms(t), "kw": kw, "pf": pf}
    if kwh is not None:
        body["kwh"] = kwh
    body.update(extra)
    return body


def machine_json(client, machine_id):
    machines = client.get("/api/machines").json()["machines"]
    return next(m for m in machines if m["id"] == machine_id)


def test_gateway_key_is_required(anon, gateway, machines):
    now = timezone.now()
    r = push(anon, gateway, [reading("1", now)], key="gw_wrong")
    assert r.status_code == 401 and r.json()["code"] == "invalid_gateway_key"
    assert anon.post("/api/ingest", {"readings": []}, format="json").status_code == 401


def test_disabled_gateway_is_refused(anon, gateway, machines):
    gateway.enabled = False
    gateway.save()
    assert push(anon, gateway, [reading("1", timezone.now())]).status_code == 403


def test_ingest_updates_live_state_and_report(anon, owner_client, gateway, machines, pf_threshold):
    t0 = timezone.now() - timedelta(minutes=10)
    r = push(anon, gateway, [
        reading("1", t0, kw=20, kwh=1000.0),
        reading("1", t0 + timedelta(seconds=60), kw=24, kwh=1000.4, current=38.5),
        reading("1", t0 + timedelta(seconds=120), kw=26, kwh=1000.85),
    ])
    assert r.status_code == 202 and r.json()["accepted"] == 3

    m = machine_json(owner_client, "sheller-1")
    assert m["on"] is True
    assert m["kw"] == 26 and m["pf"] == 0.93
    assert m["totalKwh"] == 1000.85
    assert m["runSec"] == 120 and m["todaySec"] == 120
    assert m["runKwh"] == pytest.approx(0.833, abs=0.001)  # kW x credited time, per the guide
    assert m["loadFactor"] == pytest.approx(26 / 36 * 100, abs=0.1)
    assert m["avgPfRun"] == 0.93
    assert m["runStart"] == ms(t0) and m["lastStop"] is None
    assert sum(m["hourlyKwh"]) == pytest.approx(0.85, abs=0.01)
    assert len(m["hourlyKwh"]) == 24 and len(m["hourOn"]) == 24

    totals = HourlyReport.objects.filter(machine_id="sheller-1").aggregate(k=Sum("kwh"), s=Sum("run_seconds"))
    assert totals["k"] == pytest.approx(0.85) and totals["s"] == 120


def test_serverTime_and_updatedAt_use_the_servers_clock(anon, owner_client, gateway, machines):
    push(anon, gateway, [reading("1", timezone.now() - timedelta(minutes=4))])
    body = owner_client.get("/api/machines").json()
    m = next(x for x in body["machines"] if x["id"] == "sheller-1")
    assert 0 <= body["serverTime"] - m["updatedAt"] < 5000


def test_off_machine_reports_zeroes_and_stop_time(anon, owner_client, gateway, machines):
    t0 = timezone.now() - timedelta(minutes=5)
    push(anon, gateway, [reading("1", t0, kw=20), reading("1", t0 + timedelta(seconds=30), kw=0.0, pf=0)])
    m = machine_json(owner_client, "sheller-1")
    assert m["on"] is False
    assert (m["kw"], m["pf"], m["kva"], m["current"], m["loadFactor"], m["runKwh"], m["runSec"]) == (0,) * 7
    assert m["avgPfRun"] == 0.93 and m["runStart"] is None  # last run average is kept after stop
    assert m["lastStop"] == ms(t0 + timedelta(seconds=30))
    assert m["todaySec"] == 30


def test_duplicate_and_late_samples_do_not_double_count(anon, owner_client, gateway, machines):
    t0 = timezone.now() - timedelta(minutes=5)
    batch = [reading("1", t0, kwh=10.0), reading("1", t0 + timedelta(seconds=60), kwh=10.5)]
    push(anon, gateway, batch)
    push(anon, gateway, batch)
    push(anon, gateway, [reading("1", t0 - timedelta(seconds=30), kwh=9.0)])
    m = machine_json(owner_client, "sheller-1")
    assert m["totalKwh"] == 10.5 and m["runSec"] == 60
    assert HourlyReport.objects.filter(machine_id="sheller-1").aggregate(k=Sum("kwh"))["k"] == pytest.approx(0.5)


def test_energy_falls_back_to_integrating_power_without_counters(anon, owner_client, gateway, machines):
    t0 = timezone.now() - timedelta(minutes=5)
    push(anon, gateway, [reading("1", t0, kw=36), reading("1", t0 + timedelta(seconds=100), kw=36)])
    m = machine_json(owner_client, "sheller-1")
    assert m["runKwh"] == pytest.approx(36 * 100 / 3600, abs=0.01)


def test_counter_glitch_is_ignored(anon, owner_client, gateway, machines):
    t0 = timezone.now() - timedelta(minutes=5)
    push(anon, gateway, [
        reading("1", t0, kw=20, kwh=100.0),
        reading("1", t0 + timedelta(seconds=60), kw=20, kwh=5000.0),
    ])
    m = machine_json(owner_client, "sheller-1")
    assert m["runKwh"] == pytest.approx(20 / 60, abs=0.01)


def test_bad_readings_are_rejected_individually(anon, gateway, machines):
    now = timezone.now()
    r = push(anon, gateway, [
        reading("1", now),
        {"meterId": "1", "ts": ms(now), "kw": "abc"},
        {"meterId": "1", "ts": ms(now + timedelta(hours=2)), "kw": 5},
        {"meterId": "1", "ts": ms(now), "kw": 5, "pf": 1.7},
        reading("99", now),
    ])
    body = r.json()
    assert r.status_code == 202 and body["accepted"] == 2
    assert [x["index"] for x in body["rejected"]] == [1, 2, 3]
    assert body["unknownMeters"] == []
    assert Machine.objects.get(gateway=gateway, meter_id="99").name == "Meter 99"


def test_request_with_nothing_valid_is_422(anon, gateway, machines):
    r = push(anon, gateway, [{"meterId": "1", "kw": "x"}])
    assert r.status_code == 422 and r.json()["rejected"][0]["index"] == 0


def test_single_reading_body_and_second_timestamps_are_accepted(anon, owner_client, gateway, machines):
    now = timezone.now()
    r = anon.post("/api/ingest", {"meterId": "1", "ts": int(now.timestamp()), "kw": 12}, format="json", HTTP_X_GATEWAY_KEY=gateway.raw_key)
    assert r.status_code == 202
    assert machine_json(owner_client, "sheller-1")["kw"] == 12


def test_derived_values_are_filled_in(anon, owner_client, gateway, machines):
    push(anon, gateway, [{"meterId": "1", "ts": ms(timezone.now()), "kw": 30, "kva": 40}])
    m = machine_json(owner_client, "sheller-1")
    assert m["pf"] == 0.75 and m["kva"] == 40 and m["kvar"] == pytest.approx(26.46, abs=0.01) and m["current"] > 0


def test_raw_samples_are_thinned_but_state_changes_are_kept(anon, gateway, machines, settings):
    settings.RAW_SAMPLE_INTERVAL_SEC = 15
    t0 = timezone.now() - timedelta(minutes=5)
    push(anon, gateway, [reading("1", t0 + timedelta(seconds=s)) for s in range(0, 30, 2)])
    assert Reading.objects.filter(machine_id="sheller-1").count() == 2
    push(anon, gateway, [reading("1", t0 + timedelta(seconds=31), kw=0.0, pf=0)])
    assert Reading.objects.filter(machine_id="sheller-1").count() == 3


def test_low_power_factor_raises_alert_and_sends_sms(anon, owner_client, operator, gateway, machines, pf_threshold):
    PhoneNumber.objects.create(owner=operator, digits="9000000001", label="Primary")
    now = timezone.now()
    push(anon, gateway, [reading("3", now, kw=15, pf=0.79)])
    alerts = owner_client.get("/api/alerts?plant=Plant 1").json()
    assert len(alerts) == 1
    a = alerts[0]
    assert (a["machineId"], a["param"], a["status"]) == ("whitener-2", "powerFactor", "active")
    assert a["reading"] == 0.79 and a["limit"] == 0.8 and a["plant"] == "Plant 1" and a["recoveredAt"] is None
    assert len(sms.outbox) == 1 and sms.outbox[0][0] == "9000000001" and "power factor" in sms.outbox[0][1]

    push(anon, gateway, [reading("3", now + timedelta(seconds=5), kw=15, pf=0.78)])
    assert len(sms.outbox) == 1


def test_alert_raises_and_recovers_with_one_priority(anon, owner_client, operator, gateway, machines, pf_threshold):
    PhoneNumber.objects.create(owner=operator, digits="9000000001")
    t = timezone.now() - timedelta(minutes=1)
    push(anon, gateway, [reading("1", t, pf=0.75)])
    a = owner_client.get("/api/alerts").json()[0]
    assert a["status"] == "active" and "severity" not in a
    assert len(sms.outbox) == 1

    push(anon, gateway, [reading("1", t + timedelta(seconds=5), pf=0.6)])
    assert len(sms.outbox) == 1  # getting worse does not text again

    push(anon, gateway, [reading("1", t + timedelta(seconds=10), pf=0.95)])
    a = owner_client.get("/api/alerts").json()[0]
    assert a["status"] == "recovered" and a["recoveredAt"] is not None


@pytest.mark.parametrize(
    "param, limit, bad, good",
    [
        ("overVoltage", 440, {"voltage": 450}, {"voltage": 415}),
        ("underVoltage", 380, {"voltage": 360}, {"voltage": 415}),
        ("overCurrent", 40, {"kw": 20, "current": 45}, {"kw": 20, "current": 30}),
        ("motorOverload", 100, {"kw": 30}, {"kw": 20}),
        ("noPaddyRunning", 25, {"kw": 3}, {"kw": 18}),
    ],
)
def test_each_alert_type_raises_then_recovers(anon, owner_client, operator, gateway, machines, param, limit, bad, good):
    Threshold.objects.create(owner=operator, param=param, machine=None, limit=limit)
    t = timezone.now() - timedelta(minutes=1)
    push(anon, gateway, [reading("3", t, pf=0.95, **bad)])
    alerts = owner_client.get("/api/alerts").json()
    assert [(a["param"], a["status"], a["machineId"]) for a in alerts] == [(param, "active", "whitener-2")]
    push(anon, gateway, [reading("3", t + timedelta(seconds=10), pf=0.95, **good)])
    assert owner_client.get("/api/alerts").json()[0]["status"] == "recovered"


def test_no_paddy_only_while_running_and_never_for_sortex(anon, owner_client, operator, gateway, machines):
    Threshold.objects.create(owner=operator, param="noPaddyRunning", machine=None, limit=25)
    Threshold.objects.create(owner=operator, param="overVoltage", machine=None, limit=440)
    now = timezone.now()
    push(anon, gateway, [reading("3", now, kw=0.0, pf=0), reading("4", now, kw=2, voltage=460)])
    assert owner_client.get("/api/alerts").json() == []


def test_off_machines_and_sortex_never_alert(anon, owner_client, gateway, machines, pf_threshold):
    now = timezone.now()
    push(anon, gateway, [reading("1", now, kw=0.0, pf=0.1), reading("4", now, kw=12, pf=0.5)])
    assert owner_client.get("/api/alerts").json() == []


def test_machine_going_off_recovers_its_alert(anon, owner_client, gateway, machines, pf_threshold):
    t = timezone.now() - timedelta(minutes=1)
    push(anon, gateway, [reading("3", t, pf=0.7)])
    push(anon, gateway, [reading("3", t + timedelta(seconds=10), kw=0.0, pf=0)])
    assert owner_client.get("/api/alerts").json()[0]["status"] == "recovered"


def test_machine_specific_threshold_overrides_all(anon, owner_client, operator, gateway, machines, pf_threshold):
    Threshold.objects.create(owner=operator, param="powerFactor", machine=machines["whitener-2"], limit=0.7)
    push(anon, gateway, [reading("3", timezone.now(), pf=0.75)])
    assert owner_client.get("/api/alerts").json() == []


def test_changing_thresholds_reevaluates_immediately(anon, owner_client, gateway, machines, django_capture_on_commit_callbacks):
    push(anon, gateway, [reading("3", timezone.now(), pf=0.85)])
    assert owner_client.get("/api/alerts").json() == []
    with django_capture_on_commit_callbacks(execute=True):
        r = owner_client.post("/api/thresholds", {"param": "powerFactor", "machineId": "all", "limit": 0.9}, format="json")
    assert r.status_code == 201
    assert owner_client.get("/api/alerts").json()[0]["status"] == "active"


def test_sms_cooldown_suppresses_flapping(anon, owner_client, operator, gateway, machines, pf_threshold):
    PhoneNumber.objects.create(owner=operator, digits="9000000001")
    t = timezone.now() - timedelta(minutes=2)
    for i, pf in enumerate([0.7, 0.95, 0.7, 0.95, 0.7]):
        push(anon, gateway, [reading("3", t + timedelta(seconds=10 * i), pf=pf)])
    assert len(sms.outbox) == 1
    assert Alert.objects.get().status == "active"


def test_state_row_is_created_per_machine(anon, gateway, machines):
    push(anon, gateway, [reading("1", timezone.now())])
    assert MachineState.objects.filter(machine_id="sheller-1").exists()
    assert not MachineState.objects.filter(machine_id="whitener-2").exists()


def test_hovering_at_a_limit_does_not_text_repeatedly(anon, owner_client, operator, gateway, machines, pf_threshold):
    PhoneNumber.objects.create(owner=operator, digits="9000000001")
    t = timezone.now() - timedelta(minutes=2)
    for i, pf in enumerate([0.78, 0.82, 0.78, 0.82, 0.78]):
        push(anon, gateway, [reading("3", t + timedelta(seconds=10 * i), pf=pf)])
    assert len(sms.outbox) == 1


def test_impossible_values_are_rejected_not_stored(anon, gateway, machines):
    sheller = machines["sheller-1"]
    bad = {"meterId": sheller.meter_id, "kw": 2.7e30, "pf": 0.9}
    huge_kwh = {"meterId": sheller.meter_id, "kw": 10, "kwh": 5e12}
    wild_current = {"meterId": sheller.meter_id, "kw": 10, "current": 1e20}
    assert push(anon, gateway, [bad, huge_kwh, wild_current]).status_code == 422
    assert not Reading.objects.filter(machine=sheller).exists()

    good = {"meterId": sheller.meter_id, "kw": 20, "pf": 0.9}
    r = push(anon, gateway, [good, bad])
    assert r.status_code == 202
    body = r.json()
    assert body["accepted"] == 1 and len(body["rejected"]) == 1


def test_reset_history_keeps_setup_and_needs_confirmation(anon, gateway, machines, operator):
    from django.core.management import call_command
    from django.core.management.base import CommandError

    from django.utils import timezone

    from apps.alerts.models import Alert, AlertEvent
    from apps.plants.models import Machine
    from apps.telemetry.models import MachineState, Reading

    sheller = machines["sheller-1"]
    AlertEvent.objects.create(
        owner=operator, machine=sheller, param="powerFactor", kind="raised", reading=0.5, limit_value=0.8,
        occurred_at=timezone.now(),
    )
    assert push(anon, gateway, [{"meterId": sheller.meter_id, "kw": 5, "current": 8, "voltage": 230}]).status_code == 202
    assert Reading.objects.exists()
    with pytest.raises(CommandError):
        call_command("reset_history")
    assert Reading.objects.exists()
    call_command("reset_history", "--yes")
    assert not Reading.objects.exists()
    assert not MachineState.objects.exists()
    assert not Alert.objects.exists()
    assert not AlertEvent.objects.exists()  # the Repeated Problems history goes too
    assert Machine.objects.filter(pk=sheller.pk).exists()


def test_leading_reactive_power_is_accepted(anon, gateway, machines):
    sheller = machines["sheller-1"]
    r = push(anon, gateway, [{"meterId": sheller.meter_id, "kw": 3.6, "kva": 21.4, "kvar": -21.1, "pf": 0.17}])
    assert r.status_code == 202
    assert r.json()["accepted"] == 1




def test_max_demand_kva_is_reported_and_kvar_is_optional(anon, owner_client, gateway, machines):
    t0 = timezone.now() - timedelta(minutes=2)
    r = push(anon, gateway, [
        reading("1", t0, kw=20, kva=24.0, maxDemandKva=31.5),
        reading("1", t0 + timedelta(seconds=30), kw=21, kva=25.0, maxDemandKva=31.5),
    ])
    assert r.status_code == 202
    m = machine_json(owner_client, "sheller-1")
    assert m["maxDemandKva"] == 31.5
    assert m["readingCheck"] is None  # kVAr was not measured, so there is nothing to cross-check
    assert m["kvar"] > 0  # derived from kVA and kW


def test_switch_on_and_off_are_counted_per_hour(anon, owner_client, gateway, machines):
    t0 = timezone.now() - timedelta(minutes=10)
    push(
        anon,
        gateway,
        [
            reading("1", t0, kw=20),
            reading("1", t0 + timedelta(seconds=30), kw=20),
            reading("1", t0 + timedelta(seconds=60), kw=0.0, pf=0),
            reading("1", t0 + timedelta(seconds=90), kw=0.0, pf=0),
            reading("1", t0 + timedelta(seconds=120), kw=0.0, pf=0),
        ],
    )
    t = HourlyReport.objects.filter(machine_id="sheller-1").aggregate(a=Sum("starts"), b=Sum("stops"))
    assert t["a"] == 1 and t["b"] == 1

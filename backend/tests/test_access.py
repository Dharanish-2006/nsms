import pytest
from django.utils import timezone

from apps.alerts.models import Threshold
from apps.plants.models import Gateway, Machine, Plant

from .conftest import client_for, connect, push

pytestmark = pytest.mark.django_db


@pytest.fixture
def second_gateway():
    plant = Plant.objects.create(name="Plant 2")
    gw = Gateway(name="Gateway B", plant=plant)
    gw.save()
    gw.raw_key = gw._first_key
    Machine.objects.create(id="huller-9", name="Huller", type="sheller", rated_kw=30, gateway=gw, meter_id="1")
    return gw


def ids(response):
    return sorted(m["id"] for m in response.json()["machines"])


def test_owner_sees_only_connected_gateways(anon, operator, other_user, gateway, second_gateway, machines):
    now = timezone.now()
    push(anon, gateway, [{"meterId": "1", "ts": int(now.timestamp() * 1000), "kw": 20}])

    mine = client_for(operator)
    assert ids(mine.get("/api/machines")) == []
    assert mine.get("/api/plants").json() == []

    connect(operator, gateway)
    assert ids(mine.get("/api/machines")) == ["sheller-1", "sortex-1", "whitener-2"]
    assert mine.get("/api/plants").json() == ["Plant 1"]
    assert ids(mine.get("/api/machines?plant=Plant 2")) == []
    assert ids(client_for(other_user).get("/api/machines")) == []

    assert mine.get("/api/machines/huller-9/trend").status_code == 404
    assert mine.get("/api/machines/sheller-1/trend?hours=1").status_code == 200
    assert mine.put("/api/machines/huller-9", {"ratedKw": 1}, format="json").status_code == 404


def test_assigned_but_not_connected_sees_nothing(operator, gateway, machines):
    from apps.plants.models import GatewayAssignment

    GatewayAssignment.objects.create(gateway=gateway, user=operator)
    assert ids(client_for(operator).get("/api/machines")) == []


def test_admin_has_no_access_to_monitoring_data(admin_client, anon, gateway, machines, operator):
    connect(operator, gateway)
    push(anon, gateway, [{"meterId": "1", "kw": 20}])
    for path in ("/api/machines", "/api/machines/usage?range=week", "/api/machines/sheller-1/trend",
                 "/api/alerts", "/api/reports/daily", "/api/thresholds", "/api/phones",
                 "/api/settings/notifications", "/api/plants"):  # fmt: skip
        assert admin_client.get(path).status_code == 403, path


def test_alerts_are_scoped_to_the_connected_owner(anon, operator, other_user, gateway, second_gateway, machines, pf_threshold):
    now = int(timezone.now().timestamp() * 1000)
    connect(operator, gateway)
    connect(other_user, second_gateway)
    Threshold.objects.create(owner=other_user, param="powerFactor", machine=None, limit=0.8)
    push(anon, gateway, [{"meterId": "3", "ts": now, "kw": 15, "pf": 0.7}])
    push(anon, second_gateway, [{"meterId": "1", "ts": now, "kw": 15, "pf": 0.7}])
    assert [a["machineId"] for a in client_for(operator).get("/api/alerts").json()] == ["whitener-2"]
    assert [a["machineId"] for a in client_for(other_user).get("/api/alerts").json()] == ["huller-9"]


def test_owner_edits_machine_name_rating_but_not_wiring(owner_client, gateway, machines):
    r = owner_client.put("/api/machines/sheller-1", {"ratedKw": 37.285, "name": "Sheller One"}, format="json")
    assert r.status_code == 200 and r.json()["ratedKw"] == 37.285
    assert r.json()["name"] == "Sheller One"
    # a colour sorter has no motor HP
    assert owner_client.put("/api/machines/sheller-1", {"type": "sortex", "ratedKw": 5}, format="json").status_code == 422
    r = owner_client.put("/api/machines/sheller-1", {"type": "sortex"}, format="json")
    assert r.status_code == 200 and r.json()["type"] == "sortex" and r.json()["ratedKw"] == 0
    assert owner_client.put("/api/machines/sheller-1", {"name": "  "}, format="json").status_code == 422
    assert owner_client.put("/api/machines/sheller-1", {"type": "boiler"}, format="json").status_code == 422
    r = owner_client.put("/api/machines/sheller-1", {"meterId": "9", "gatewayId": "x"}, format="json")
    assert r.status_code == 200 and Machine.objects.get(pk="sheller-1").meter_id == "1"
    assert owner_client.put("/api/machines/sheller-1", {"ratedKw": -1}, format="json").status_code == 422
    assert owner_client.post("/api/machines", {}, format="json").status_code == 405
    assert owner_client.delete("/api/machines/sheller-1").status_code == 405


def test_threshold_validation_and_ownership(owner_client, other_user, machines):
    ok = {"param": "powerFactor", "machineId": "all", "limit": 0.8}
    assert owner_client.post("/api/thresholds", {"param": "powerFactor", "machineId": "all"}, format="json").status_code == 422
    assert owner_client.post("/api/thresholds", {**ok, "limit": 1.5}, format="json").status_code == 422
    assert owner_client.post("/api/thresholds", {**ok, "param": "overVoltage", "limit": 5000}, format="json").status_code == 422
    assert owner_client.post("/api/thresholds", {**ok, "param": "noPaddyRunning", "limit": 150}, format="json").status_code == 422
    assert owner_client.post("/api/thresholds", {**ok, "machineId": "nope"}, format="json").status_code == 422

    created = owner_client.post("/api/thresholds", ok, format="json").json()
    assert owner_client.post("/api/thresholds", ok, format="json").status_code == 409
    one_machine = {"param": "powerFactor", "machineId": "sheller-1", "limit": 0.7}
    assert owner_client.post("/api/thresholds", one_machine, format="json").status_code == 201
    r = owner_client.put(f"/api/thresholds/{created['id']}", {**ok, "limit": 0.85}, format="json")
    assert r.status_code == 200 and r.json()["limit"] == 0.85
    assert owner_client.post("/api/thresholds", {"param": "overCurrent", "machineId": "all", "limit": 60}, format="json").status_code == 201
    assert "severity" not in str(owner_client.get("/api/thresholds").json())
    owner_client.delete(f"/api/thresholds/{owner_client.get('/api/thresholds').json()[-1]['id']}")

    theirs = client_for(other_user)
    assert theirs.get("/api/thresholds").json() == []
    assert theirs.put(f"/api/thresholds/{created['id']}", ok, format="json").status_code == 404
    assert theirs.delete(f"/api/thresholds/{created['id']}").status_code == 404

    assert owner_client.delete(f"/api/thresholds/{created['id']}").status_code == 204
    assert Threshold.objects.count() == 1


def test_phone_numbers_are_per_owner(owner_client, other_user):
    assert owner_client.post("/api/phones", {"digits": "12345"}, format="json").status_code == 422
    r = owner_client.post("/api/phones", {"digits": "9000000001", "label": "Primary contact"}, format="json")
    assert r.status_code == 201 and r.json()["digits"] == "9000000001"
    assert owner_client.post("/api/phones", {"digits": "9000000001"}, format="json").status_code == 409
    other = owner_client.post("/api/phones", {"digits": "9000000002"}, format="json").json()
    assert owner_client.put(f"/api/phones/{other['id']}", {"digits": "9000000001", "label": "x"}, format="json").status_code == 409
    assert owner_client.put(f"/api/phones/{other['id']}", {"digits": "9000000003", "label": "x"}, format="json").status_code == 200

    theirs = client_for(other_user)
    assert theirs.get("/api/phones").json() == []
    assert theirs.post("/api/phones", {"digits": "9000000001"}, format="json").status_code == 201
    assert theirs.delete(f"/api/phones/{other['id']}").status_code == 404
    assert owner_client.delete(f"/api/phones/{other['id']}").status_code == 204


def test_notification_settings_and_alerts_off_means_no_sms(anon, owner_client, operator, gateway, machines, pf_threshold):
    from apps.common import sms

    assert owner_client.get("/api/settings/notifications").json() == {
        "alertsEnabled": True, "autoReports": False, "reportFrequency": "day",
    }  # fmt: skip
    r = owner_client.put("/api/settings/notifications", {"alertsEnabled": False, "autoReports": True, "reportFrequency": "week"}, format="json")
    assert r.status_code == 200 and r.json()["reportFrequency"] == "week"
    assert owner_client.put("/api/settings/notifications", {"alertsEnabled": True, "autoReports": True, "reportFrequency": "year"}, format="json").status_code == 422

    owner_client.post("/api/phones", {"digits": "9000000001"}, format="json")
    push(anon, gateway, [{"meterId": "3", "kw": 15, "pf": 0.7}])
    assert len(owner_client.get("/api/alerts").json()) == 1
    assert sms.outbox == []


def test_owner_can_rename_connected_plant(anon, operator, other_user, gateway, second_gateway, machines):
    connect(operator, gateway)
    mine = client_for(operator)

    r = mine.post("/api/plants/rename", {"name": "Plant 1", "newName": "  PTR RICE   AND DHALL MILL "}, format="json")
    assert r.status_code == 200
    assert r.json() == {"name": "PTR RICE AND DHALL MILL"}
    assert mine.get("/api/plants").json() == ["PTR RICE AND DHALL MILL"]

    # a name already used by another plant is refused
    r = mine.post("/api/plants/rename", {"name": "PTR RICE AND DHALL MILL", "newName": "plant 2"}, format="json")
    assert r.status_code == 409
    # not the owner's plant
    assert mine.post("/api/plants/rename", {"name": "Plant 2", "newName": "X"}, format="json").status_code == 404
    assert client_for(other_user).post("/api/plants/rename", {"name": "Plant 2", "newName": "X"}, format="json").status_code == 404
    # blank name
    assert mine.post("/api/plants/rename", {"name": "PTR RICE AND DHALL MILL", "newName": "   "}, format="json").status_code == 422

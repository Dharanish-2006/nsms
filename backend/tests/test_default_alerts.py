from datetime import timedelta

from django.utils import timezone

from apps.alerts.models import Threshold

from .test_ingest import push, reading


def test_owner_starts_with_the_five_default_limits(owner_client):
    rows = {t["param"]: t["limit"] for t in owner_client.get("/api/thresholds").json()}
    assert rows == {
        "overVoltage": 250,
        "underVoltage": 200,
        "overCurrent": 10,
        "motorOverload": 100,
        "noPaddyRunning": 30,
    }


def test_a_deleted_default_stays_deleted(owner_client):
    rows = owner_client.get("/api/thresholds").json()
    gone = next(t for t in rows if t["param"] == "overCurrent")
    assert owner_client.delete(f"/api/thresholds/{gone['id']}").status_code in (200, 204)
    assert "overCurrent" not in {t["param"] for t in owner_client.get("/api/thresholds").json()}


def test_defaults_raise_alerts_on_ingest(anon, owner_client, gateway, machines):
    t = timezone.now() - timedelta(minutes=1)
    push(anon, gateway, [reading("3", t, kw=3, current=12, voltage=260, pf=0.95)])
    raised = {a["param"] for a in owner_client.get("/api/alerts").json()}
    assert raised == {"overVoltage", "overCurrent", "noPaddyRunning"}
    assert Threshold.objects.filter(machine__isnull=True).count() == 5

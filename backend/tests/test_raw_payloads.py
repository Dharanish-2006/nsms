import pytest
from django.utils import timezone

from apps.telemetry.ingest import RAW_KEEP
from apps.telemetry.models import RawPayload

from .conftest import push

pytestmark = pytest.mark.django_db


def one(meter="1"):
    return {"meterId": meter, "ts": int(timezone.now().timestamp() * 1000), "kw": 5.0, "pf": 0.9}


def test_ingest_keeps_the_raw_json_and_the_outcome(anon, gateway, machines):
    assert push(anon, gateway, [one()]).status_code == 202
    row = RawPayload.objects.get(gateway=gateway)
    assert row.source == "http" and row.accepted == 1 and row.rejected == 0
    assert row.payload["readings"][0]["kw"] == 5.0


def test_only_the_newest_are_kept(anon, gateway, machines):
    for _ in range(RAW_KEEP + 5):
        push(anon, gateway, [one()])
    assert RawPayload.objects.filter(gateway=gateway).count() == RAW_KEEP


def test_admin_reads_raw_data_newest_first_and_only_newer(admin_client, anon, gateway, machines):
    push(anon, gateway, [one()])
    push(anon, gateway, [one()])
    url = f"/api/admin-portal/gateways/{gateway.pk}/raw"
    items = admin_client.get(url).json()["items"]
    assert len(items) == 2 and items[0]["id"] > items[1]["id"]
    newer = admin_client.get(url, {"after": items[0]["id"]}).json()["items"]
    assert newer == []


def test_only_admins_can_read_raw_data(user_client, gateway):
    assert user_client.get(f"/api/admin-portal/gateways/{gateway.pk}/raw").status_code == 403

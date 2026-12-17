from datetime import timedelta

import pytest
from django.core.management import call_command
from django.utils import timezone

from apps.alerts.models import NotificationSettings, PushDevice
from apps.common import push as push_service

from .conftest import client_for, make_user
from .test_ingest import reading
from .conftest import push as ingest

SUB = {
    "kind": "webpush",
    "subscription": {"endpoint": "https://fcm.googleapis.com/fcm/send/abc", "keys": {"p256dh": "BPkey", "auth": "authkey"}},
}


def test_config_reports_push_state(owner_client):
    r = owner_client.get("/api/push/config").json()
    assert r["enabled"] is True and r["devices"] == 0


def test_subscribe_is_idempotent_and_listed(owner_client, operator):
    assert owner_client.post("/api/push/subscribe", SUB, format="json").status_code == 201
    assert owner_client.post("/api/push/subscribe", SUB, format="json").status_code == 201
    assert PushDevice.objects.filter(owner=operator).count() == 1
    assert owner_client.get("/api/push/config").json()["devices"] == 1


def test_subscribe_validates_input(owner_client):
    bad = {"kind": "webpush", "subscription": {"endpoint": "http://insecure", "keys": {"p256dh": "a", "auth": "b"}}}
    assert owner_client.post("/api/push/subscribe", bad, format="json").status_code == 422
    assert owner_client.post("/api/push/subscribe", {"kind": "webpush", "subscription": {}}, format="json").status_code == 422
    assert owner_client.post("/api/push/subscribe", {"kind": "fcm", "token": ""}, format="json").status_code == 422
    assert owner_client.post("/api/push/subscribe", {"kind": "carrier-pigeon"}, format="json").status_code == 422


def test_fcm_token_registers(owner_client, operator):
    r = owner_client.post("/api/push/subscribe", {"kind": "fcm", "token": "tok123"}, format="json")
    assert r.status_code == 201
    assert PushDevice.objects.get(owner=operator).kind == "fcm"


def test_device_moves_to_the_account_that_signs_in_last(owner_client, operator, db):
    other = make_user("ravi")
    PushDevice.objects.create(owner=other, kind="webpush", endpoint=SUB["subscription"]["endpoint"], p256dh="x", auth="y")
    owner_client.post("/api/push/subscribe", SUB, format="json")
    assert PushDevice.objects.get().owner_id == operator.pk


def test_unsubscribe_only_removes_own_device(owner_client, operator, db):
    other = make_user("ravi")
    PushDevice.objects.create(owner=other, kind="webpush", endpoint="https://fcm.googleapis.com/fcm/send/theirs", p256dh="x", auth="y")
    owner_client.post("/api/push/subscribe", SUB, format="json")
    owner_client.post("/api/push/unsubscribe", {"endpoint": "https://fcm.googleapis.com/fcm/send/theirs"}, format="json")
    assert PushDevice.objects.count() == 2
    assert owner_client.post("/api/push/unsubscribe", {"endpoint": SUB["subscription"]["endpoint"]}, format="json").status_code == 204
    assert PushDevice.objects.count() == 1


def test_push_endpoints_need_a_signed_in_owner(anon, admin_client):
    assert anon.get("/api/push/config").status_code in (401, 403)
    assert anon.post("/api/push/subscribe", SUB, format="json").status_code in (401, 403)


def test_test_button_sends_to_own_devices(owner_client):
    owner_client.post("/api/push/subscribe", SUB, format="json")
    assert owner_client.post("/api/push/test").json() == {"sent": 1}
    assert push_service.outbox[0][2]["title"] == "Test notification"


def test_alert_sends_a_phone_notification(anon, owner_client, operator, gateway, machines, pf_threshold):
    owner_client.post("/api/push/subscribe", SUB, format="json")
    ingest(anon, gateway, [reading("3", timezone.now(), kw=15, pf=0.79)])
    assert len(push_service.outbox) == 1
    owner_id, kind, payload = push_service.outbox[0]
    assert owner_id == operator.pk and kind == "webpush"
    assert "Whitener 2" in payload["title"] and "power factor" in payload["body"] and payload["url"] == "/alerts"
    # getting worse does not notify again, like the SMS cooldown
    ingest(anon, gateway, [reading("3", timezone.now() + timedelta(seconds=5), kw=15, pf=0.78)])
    assert len(push_service.outbox) == 1


def test_alerts_switched_off_means_no_notification(anon, owner_client, operator, gateway, machines, pf_threshold):
    owner_client.post("/api/push/subscribe", SUB, format="json")
    NotificationSettings.objects.update_or_create(owner=operator, defaults={"alerts_enabled": False})
    ingest(anon, gateway, [reading("3", timezone.now(), kw=15, pf=0.79)])
    assert push_service.outbox == []


def test_other_owners_are_not_notified(anon, owner_client, gateway, machines, pf_threshold, db):
    other = make_user("ravi")
    client_for(other).post("/api/push/subscribe", {**SUB, "subscription": {**SUB["subscription"], "endpoint": "https://fcm.googleapis.com/fcm/send/z"}}, format="json")
    ingest(anon, gateway, [reading("3", timezone.now(), kw=15, pf=0.79)])
    assert push_service.outbox == []


def test_expired_device_is_forgotten(owner_client, operator, monkeypatch):
    owner_client.post("/api/push/subscribe", SUB, format="json")

    def gone(device, payload):
        raise push_service.Gone

    monkeypatch.setattr(push_service, "_deliver", gone)
    assert push_service.send_to_owner(operator.pk, "t", "b") == 0
    assert PushDevice.objects.count() == 0


def test_one_failing_device_does_not_block_the_others(owner_client, operator, monkeypatch):
    owner_client.post("/api/push/subscribe", SUB, format="json")
    PushDevice.objects.create(owner=operator, kind="fcm", endpoint="tok", p256dh="", auth="")
    seen = []

    def flaky(device, payload):
        if device.kind == "webpush":
            raise RuntimeError("network")
        seen.append(device.endpoint)

    monkeypatch.setattr(push_service, "_deliver", flaky)
    assert push_service.send_to_owner(operator.pk, "t", "b") == 1
    assert seen == ["tok"] and PushDevice.objects.count() == 2


def test_disabled_when_no_keys_are_set(owner_client, operator, settings):
    settings.PUSH_BACKEND = "auto"
    settings.VAPID_PUBLIC_KEY = settings.VAPID_PRIVATE_KEY = settings.FCM_CREDENTIALS_FILE = ""
    assert owner_client.get("/api/push/config").json()["enabled"] is False
    assert push_service.send_to_owner(operator.pk, "t", "b") == 0


def test_generated_vapid_keys_work_with_pywebpush(capsys):
    from py_vapid import Vapid

    call_command("generate_vapid")
    out = capsys.readouterr().out
    private = next(line for line in out.splitlines() if line.startswith("VAPID_PRIVATE_KEY=")).split("=", 1)[1]
    public = next(line for line in out.splitlines() if line.startswith("VAPID_PUBLIC_KEY=")).split("=", 1)[1]
    assert Vapid.from_string(private) is not None
    assert len(public) == 87  # 65-byte uncompressed point, base64url without padding


@pytest.mark.parametrize(
    "url",
    [
        "https://localhost/hook",
        "https://169.254.169.254/latest",
        "https://internal.service.local/x",
        "https://evil.example.com/fcm.googleapis.com",
        "https://fcm.googleapis.com.evil.com/x",
        "https://user:pw@fcm.googleapis.com/x",
        "https://fcm.googleapis.com:8443/x",
        "http://fcm.googleapis.com/x",
    ],
)
def test_push_endpoint_must_be_a_real_push_service(owner_client, url):
    body = {"kind": "webpush", "subscription": {"endpoint": url, "keys": {"p256dh": "a", "auth": "b"}}}
    assert owner_client.post("/api/push/subscribe", body, format="json").status_code == 422
    assert PushDevice.objects.count() == 0


@pytest.mark.parametrize(
    "url",
    [
        "https://fcm.googleapis.com/fcm/send/x",
        "https://updates.push.services.mozilla.com/wpush/v2/x",
        "https://web.push.apple.com/x",
        "https://wns2-par02p.notify.windows.com/w/?token=x",
    ],
)
def test_real_push_services_are_accepted(url):
    assert push_service.is_push_service_url(url)


def test_delayed_test_notification_reports_devices_without_sending_yet(owner_client, operator, monkeypatch):
    import threading

    started = []

    class FakeTimer:
        def __init__(self, delay, fn, args=(), kwargs=None):
            started.append((delay, fn, args, kwargs))

        def start(self):
            pass

    monkeypatch.setattr(threading, "Timer", FakeTimer)
    PushDevice.objects.create(owner=operator, kind="fcm", endpoint="tok-1", label="Android app")
    push_service.outbox.clear()
    r = owner_client.post("/api/push/test", {"delay": 10}, format="json")
    assert r.status_code == 200 and r.json() == {"sent": 1, "delayed": 10}
    assert [d for d, *_ in started] == [10]
    assert push_service.outbox == []  # it is sent after the delay, so the person can close the app first

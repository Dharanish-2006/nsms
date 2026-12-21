import hashlib
import hmac
import json

import pytest
from django.core import mail
from django.core.cache import cache
from rest_framework.test import APIClient

from apps.orders import razorpay
from apps.orders.models import Order


@pytest.fixture(autouse=True)
def _fresh():
    cache.clear()


GOOD = {
    "package": "rr5",
    "name": "  Ravi   Kumar ",
    "mobile": "+91 98765 43210",
    "email": "ravi@example.com",
    "address": "12 Mill Road, Thanjavur",
    "pincode": "613001",
}


def gateway_on(settings):
    settings.RAZORPAY_KEY_ID = "rzp_test_id"
    settings.RAZORPAY_KEY_SECRET = "secret"
    settings.RAZORPAY_WEBHOOK_SECRET = "whsec"
    settings.RAZORPAY_PLAN_ID = "plan_1"
    settings.ENQUIRY_NOTIFY_EMAIL = "team@example.com"


def test_packages_list_has_both_packages_and_the_prices(db):
    r = APIClient().get("/api/packages").json()
    assert [p["code"] for p in r["packages"]] == ["rr5", "br10"]
    assert [len(p["machines"]) for p in r["packages"]] == [5, 9]
    assert all(p["setupInr"] == 10000 and p["monthlyInr"] == 1000 for p in r["packages"])
    assert r["payOnline"] is False


def test_order_without_a_gateway_is_saved_and_the_team_emailed(db, settings):
    settings.ENQUIRY_NOTIFY_EMAIL = "team@example.com"
    r = APIClient().post("/api/orders", GOOD, format="json")
    assert r.status_code == 201 and r.json()["payOnline"] is False
    o = Order.objects.get()
    assert (o.name, o.mobile, o.setup_inr, o.monthly_inr, o.status) == (
        "Ravi Kumar", "9876543210", 10000, 1000, "requested",
    )  # fmt: skip
    assert "9876543210" in mail.outbox[0].body


@pytest.mark.parametrize(
    "bad",
    [{"package": "x"}, {"mobile": "123"}, {"email": "nope"}, {"pincode": "12"}, {"address": "x"}, {"gstin": "abc"}],
)
def test_order_validates_input(db, bad):
    assert APIClient().post("/api/orders", {**GOOD, **bad}, format="json").status_code == 422
    assert Order.objects.count() == 0


def test_the_price_cannot_be_chosen_by_the_browser(db, settings):
    settings.RAZORPAY_KEY_ID = ""
    APIClient().post("/api/orders", {**GOOD, "setupInr": 1, "setup_inr": 1}, format="json")
    assert Order.objects.get().setup_inr == 10000


def test_bot_field_is_ignored(db):
    r = APIClient().post("/api/orders", {**GOOD, "website": "http://spam"}, format="json")
    assert r.status_code == 201 and Order.objects.count() == 0


def test_order_with_gateway_creates_a_subscription_with_setup_addon(db, settings, monkeypatch):
    gateway_on(settings)
    sent = {}

    class Resp:
        status_code = 200

        def json(self):
            return {"id": "sub_123"}

    def fake_post(url, json=None, auth=None, timeout=None):
        sent.update(url=url, body=json, auth=auth)
        return Resp()

    monkeypatch.setattr(razorpay.requests, "post", fake_post)
    r = APIClient().post("/api/orders", GOOD, format="json").json()
    assert r["payOnline"] is True and r["subscriptionId"] == "sub_123" and r["keyId"] == "rzp_test_id"
    assert "secret" not in json.dumps(r).lower()
    assert sent["url"].endswith("/subscriptions") and sent["body"]["plan_id"] == "plan_1"
    assert sent["body"]["addons"][0]["item"]["amount"] == 1_000_000
    assert Order.objects.get().status == "awaiting_payment"


def test_gateway_failure_keeps_the_order_for_the_team(db, settings, monkeypatch):
    gateway_on(settings)

    def boom(*a, **k):
        raise razorpay.requests.ConnectionError("down")

    monkeypatch.setattr(razorpay.requests, "post", boom)
    r = APIClient().post("/api/orders", GOOD, format="json").json()
    assert r["payOnline"] is False
    assert Order.objects.get().status == "requested" and mail.outbox


def awaiting(settings):
    gateway_on(settings)
    return Order.objects.create(
        package="rr5", name="R", mobile="9876543210", email="r@example.com", address="addr addr",
        pincode="613001", setup_inr=10000, monthly_inr=1000, status="awaiting_payment", subscription_id="sub_1",
    )  # fmt: skip


def sign(pay, sub):
    return hmac.new(b"secret", f"{pay}|{sub}".encode(), hashlib.sha256).hexdigest()


def test_verify_marks_paid_only_with_a_good_signature(db, settings):
    o = awaiting(settings)
    c = APIClient()
    url = f"/api/orders/{o.public_id}/verify"
    bad = c.post(url, {"paymentId": "pay_1", "subscriptionId": "sub_1", "signature": "0" * 64}, format="json")
    assert bad.status_code == 400
    o.refresh_from_db()
    assert o.status == "awaiting_payment"
    ok = c.post(url, {"paymentId": "pay_1", "subscriptionId": "sub_1", "signature": sign("pay_1", "sub_1")}, format="json")
    assert ok.status_code == 200
    o.refresh_from_db()
    assert o.status == "paid" and o.payment_id == "pay_1" and o.paid_at
    assert "PAID" in mail.outbox[0].subject


def test_verify_rejects_a_signature_for_another_subscription(db, settings):
    o = awaiting(settings)
    r = APIClient().post(
        f"/api/orders/{o.public_id}/verify",
        {"paymentId": "pay_1", "subscriptionId": "sub_other", "signature": sign("pay_1", "sub_other")},
        format="json",
    )
    assert r.status_code == 400


def test_webhook_checks_signature_and_marks_paid_once(db, settings):
    o = awaiting(settings)
    body = json.dumps({"event": "subscription.authenticated", "payload": {"subscription": {"entity": {"id": "sub_1"}}}})
    c = APIClient()
    assert c.post("/api/razorpay/webhook", body, content_type="application/json", HTTP_X_RAZORPAY_SIGNATURE="bad").status_code == 400
    sig = hmac.new(b"whsec", body.encode(), hashlib.sha256).hexdigest()
    for _ in range(2):
        r = c.post("/api/razorpay/webhook", body, content_type="application/json", HTTP_X_RAZORPAY_SIGNATURE=sig)
        assert r.status_code == 200
    o.refresh_from_db()
    assert o.status == "paid" and len(mail.outbox) == 1


def test_admin_can_list_and_close_orders_and_others_cannot(db, settings, admin_client, operator):
    from .conftest import client_for

    o = awaiting(settings)
    assert admin_client.get("/api/admin-portal/orders").json()[0]["package"] == "RR-5"
    assert client_for(operator).get("/api/admin-portal/orders").status_code == 403
    r = admin_client.put(f"/api/admin-portal/orders/{o.pk}", {"status": "fulfilled"}, format="json")
    assert r.json()["status"] == "fulfilled"
    assert admin_client.put(f"/api/admin-portal/orders/{o.pk}", {"status": "paid"}, format="json").status_code == 422

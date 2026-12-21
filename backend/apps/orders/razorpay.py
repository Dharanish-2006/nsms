"""Razorpay Subscriptions over plain HTTPS. The customer pays the setup charge when they approve the
monthly mandate; the monthly fee then starts one month later. Keys come only from the environment."""

import hashlib
import hmac
import logging
import time

import requests
from django.conf import settings

logger = logging.getLogger(__name__)
API = "https://api.razorpay.com/v1"
MONTH_SEC = 30 * 24 * 3600
CYCLES = 120  # ten years of months; the customer or the team can cancel any time


class GatewayError(Exception):
    pass


def plan_id_for(code):
    return getattr(settings, f"RAZORPAY_PLAN_ID_{code.upper()}", "") or settings.RAZORPAY_PLAN_ID


def configured(code):
    return bool(settings.RAZORPAY_KEY_ID and settings.RAZORPAY_KEY_SECRET and plan_id_for(code))


def _post(path, body):
    try:
        r = requests.post(
            f"{API}{path}", json=body, auth=(settings.RAZORPAY_KEY_ID, settings.RAZORPAY_KEY_SECRET), timeout=15
        )
    except requests.RequestException as exc:
        raise GatewayError(str(exc)) from exc
    if r.status_code >= 300:
        logger.warning("Razorpay %s failed: %s %s", path, r.status_code, r.text[:300])
        raise GatewayError(f"Razorpay returned {r.status_code}")
    return r.json()


def create_subscription(order, package):
    body = {
        "plan_id": plan_id_for(order.package),
        "total_count": CYCLES,
        "quantity": 1,
        "customer_notify": 1,
        "start_at": int(time.time()) + MONTH_SEC,
        "addons": [
            {
                "item": {
                    "name": f"RicemillMart {package['name']} setup",
                    "amount": order.setup_inr * 100,
                    "currency": "INR",
                }
            }
        ],
        "notes": {"order": str(order.public_id), "package": order.package},
    }
    return _post("/subscriptions", body)["id"]


def create_plan(package):
    return _post(
        "/plans",
        {
            "period": "monthly",
            "interval": 1,
            "item": {
                "name": f"RicemillMart {package['name']} monthly",
                "amount": package["monthlyInr"] * 100,
                "currency": "INR",
            },
        },
    )["id"]


def _same(expected, given):
    return hmac.compare_digest(expected.encode(), str(given or "").encode())


def checkout_signature_ok(payment_id, subscription_id, signature):
    if not settings.RAZORPAY_KEY_SECRET:
        return False
    digest = hmac.new(
        settings.RAZORPAY_KEY_SECRET.encode(), f"{payment_id}|{subscription_id}".encode(), hashlib.sha256
    ).hexdigest()
    return _same(digest, signature)


def webhook_signature_ok(raw_body, signature):
    if not settings.RAZORPAY_WEBHOOK_SECRET:
        return False
    digest = hmac.new(settings.RAZORPAY_WEBHOOK_SECRET.encode(), raw_body, hashlib.sha256).hexdigest()
    return _same(digest, signature)

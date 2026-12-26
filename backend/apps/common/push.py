"""Alert notifications to phones: Web Push (browsers and the installed PWA) and FCM (Android app)."""

import json
import logging

from django.conf import settings
from django.db.models import Q
from django.utils import timezone

logger = logging.getLogger(__name__)

# Messages sent while PUSH_BACKEND = "locmem" (tests).
outbox = []


# Hosts of the push services that Chrome/Edge/Brave, Firefox, Safari and Samsung Internet use.
PUSH_SERVICE_SUFFIXES = (
    ".googleapis.com",
    ".push.services.mozilla.com",
    ".push.apple.com",
    ".notify.windows.com",
    ".push.samsungosp.com",
)


def is_push_service_url(url):
    from urllib.parse import urlsplit

    try:
        parts = urlsplit(url)
        host = (parts.hostname or "").lower()
        port = parts.port
    except ValueError:
        return False
    if parts.scheme != "https" or parts.username or parts.password or port not in (None, 443):
        return False
    return any(host == suffix[1:] or host.endswith(suffix) for suffix in PUSH_SERVICE_SUFFIXES)


class Gone(Exception):
    """The device is no longer registered (uninstalled or permission withdrawn): forget it."""


def _backend():
    mode = settings.PUSH_BACKEND
    if mode == "auto":
        return "on" if (webpush_ready() or fcm_ready()) else "off"
    return mode


def webpush_ready():
    return bool(settings.VAPID_PUBLIC_KEY and settings.VAPID_PRIVATE_KEY)


def fcm_ready():
    return bool(settings.FCM_CREDENTIALS_FILE)


def public_config():
    mode = _backend()
    return {
        "enabled": mode in ("on", "locmem") and (webpush_ready() or fcm_ready() or mode == "locmem"),
        "publicKey": settings.VAPID_PUBLIC_KEY if (webpush_ready() or mode == "locmem") else "",
        "fcm": fcm_ready() or mode == "locmem",
    }


def _send_webpush(device, payload):
    from pywebpush import WebPushException, webpush

    try:
        webpush(
            subscription_info={"endpoint": device.endpoint, "keys": {"p256dh": device.p256dh, "auth": device.auth}},
            data=json.dumps(payload),
            vapid_private_key=settings.VAPID_PRIVATE_KEY,
            vapid_claims={"sub": settings.VAPID_SUBJECT},
            ttl=3600,
        )
    except WebPushException as exc:
        status = getattr(getattr(exc, "response", None), "status_code", None)
        if status in (404, 410):
            raise Gone from exc
        raise


_fcm = {"creds": None}


def _send_fcm(device, payload):
    import google.auth.transport.requests
    import requests
    from google.oauth2 import service_account

    creds = _fcm["creds"]
    if creds is None:
        creds = service_account.Credentials.from_service_account_file(
            settings.FCM_CREDENTIALS_FILE, scopes=["https://www.googleapis.com/auth/firebase.messaging"]
        )
        _fcm["creds"] = creds
    if not creds.valid:
        creds.refresh(google.auth.transport.requests.Request())
    resp = requests.post(
        f"https://fcm.googleapis.com/v1/projects/{creds.project_id}/messages:send",
        headers={"Authorization": f"Bearer {creds.token}"},
        json={
            "message": {
                "token": device.endpoint,
                "notification": {"title": payload["title"], "body": payload["body"]},
                "data": {"url": payload.get("url", "/alerts")},
                "android": {"priority": "HIGH", "notification": {"channel_id": "alerts", "tag": payload.get("tag", "")}},
            }
        },
        timeout=10,
    )
    if resp.status_code in (404, 410) or (resp.status_code == 400 and "UNREGISTERED" in resp.text):
        raise Gone
    resp.raise_for_status()


def _deliver(device, payload):
    mode = settings.PUSH_BACKEND
    if mode == "locmem":
        outbox.append((device.owner_id, device.kind, payload))
    elif device.kind == "fcm":
        _send_fcm(device, payload)
    else:
        _send_webpush(device, payload)


def send_to_owner(owner_id, title, body, url="/alerts", tag=""):
    """Send one notification to every device of an owner. Returns how many were delivered."""
    from apps.alerts.models import PushDevice

    if _backend() == "off":
        return 0
    payload = {"title": title, "body": body, "url": url, "tag": tag}
    sent = 0
    # The owner's own devices and those of their sub-accounts.
    devices = PushDevice.objects.filter(
        Q(owner_id=owner_id) | Q(owner__parent_id=owner_id), owner__is_active=True
    )
    for device in devices:
        try:
            _deliver(device, payload)
        except Gone:
            device.delete()
            continue
        except Exception:  # noqa: BLE001
            logger.exception("Push to device %s failed", device.pk)
            continue
        device.last_sent_at = timezone.now()
        device.save(update_fields=["last_sent_at"])
        sent += 1
    return sent

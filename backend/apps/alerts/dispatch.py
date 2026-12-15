import logging
from concurrent.futures import ThreadPoolExecutor

from django.conf import settings

from apps.common import push
from apps.common.realtime import gateway_group, group_send
from apps.common.sms import send_sms

from .models import NotificationSettings, PhoneNumber
from .serializers import alert_json

logger = logging.getLogger(__name__)

_sms_pool = ThreadPoolExecutor(max_workers=2, thread_name_prefix="alert-sms")


_WORDING = {
    "powerFactor": ("power factor", "", "below"),
    "overVoltage": ("voltage", " V", "above"),
    "underVoltage": ("voltage", " V", "below"),
    "overCurrent": ("current", " A", "above"),
    "motorOverload": ("motor load", "%", "above"),
    "noPaddyRunning": ("motor load", "%", "below"),
}
_TITLE = {
    "powerFactor": "Low power factor",
    "overVoltage": "Over voltage",
    "underVoltage": "Under voltage",
    "overCurrent": "Over current",
    "motorOverload": "Motor overload",
    "noPaddyRunning": "No paddy running",
}


def _message(alert):
    what, unit, side = _WORDING.get(alert.param, (alert.param, "", "past"))
    digits = 2 if alert.param == "powerFactor" else 1
    return (
        f"ALERT - {_TITLE.get(alert.param, alert.param)}: {alert.machine.name} ({alert.machine.gateway.plant.name}) "
        f"{what} is {alert.reading:.{digits}f}{unit}, {side} the {alert.limit_value:.{digits}f}{unit} limit."
    )


def _send_all(numbers, text):
    for digits in numbers:
        try:
            send_sms(digits, text)
        except Exception:  # noqa: BLE001 
            logger.exception("SMS to %s failed", digits)


def _alerts_enabled(owner_id):
    prefs = NotificationSettings.objects.filter(owner_id=owner_id).first()
    return prefs is None or prefs.alerts_enabled


def _numbers_for(owner_id):
    if not _alerts_enabled(owner_id):
        return []
    return list(PhoneNumber.objects.filter(owner_id=owner_id).values_list("digits", flat=True))


def _push_alert(owner_id, alert):
    """Phone notification (browser / Android app). Quiet when the owner switched alerts off."""
    if not _alerts_enabled(owner_id):
        return
    what = _TITLE.get(alert.param, alert.param)
    try:
        push.send_to_owner(
            owner_id,
            f"{what}: {alert.machine.name}",
            _message(alert).removeprefix("ALERT - "),
            tag=f"alert-{alert.key}",
        )
    except Exception:  # noqa: BLE001
        logger.exception("Push notification failed")


def dispatch(events):
    if not events:
        return
    numbers_by_gateway = {}
    for event in events:
        alert = event.alert
        gateway_id = alert.machine.gateway_id
        group_send([gateway_group(gateway_id)], {"type": "alert.event", "kind": event.kind, "alert": alert_json(alert)})

        if event.notify:
            owner_id = alert.threshold.owner_id
            if settings.ALERT_SMS_ASYNC:
                _sms_pool.submit(_push_alert, owner_id, alert)
            else:
                _push_alert(owner_id, alert)
            if gateway_id not in numbers_by_gateway:
                numbers_by_gateway[gateway_id] = _numbers_for(owner_id)
            numbers = numbers_by_gateway[gateway_id]
            if numbers:
                text = _message(alert)
                if settings.ALERT_SMS_ASYNC:
                    _sms_pool.submit(_send_all, numbers, text)
                else:
                    _send_all(numbers, text)


def refresh_all_dashboards(user):
    from apps.plants.access import accessible_gateway_ids

    group_send([gateway_group(pk) for pk in accessible_gateway_ids(user)], {"type": "alerts.refresh"})

import logging
from concurrent.futures import ThreadPoolExecutor

from django.conf import settings

from apps.common import push
from apps.common.realtime import gateway_group, group_send

from .models import NotificationSettings
from .serializers import alert_json

logger = logging.getLogger(__name__)

_push_pool = ThreadPoolExecutor(max_workers=2, thread_name_prefix="alert-push")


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


def _alerts_enabled(owner_id):
    prefs = NotificationSettings.objects.filter(owner_id=owner_id).first()
    return prefs is None or prefs.alerts_enabled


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
    for event in events:
        alert = event.alert
        gateway_id = alert.machine.gateway_id
        group_send([gateway_group(gateway_id)], {"type": "alert.event", "kind": event.kind, "alert": alert_json(alert)})

        if event.notify:
            owner_id = alert.threshold.owner_id
            if settings.ALERT_PUSH_ASYNC:
                _push_pool.submit(_push_alert, owner_id, alert)
            else:
                _push_alert(owner_id, alert)


def refresh_all_dashboards(user):
    from apps.plants.access import accessible_gateway_ids

    group_send([gateway_group(pk) for pk in accessible_gateway_ids(user)], {"type": "alerts.refresh"})

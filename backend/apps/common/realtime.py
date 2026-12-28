
import logging

from asgiref.sync import async_to_sync
from channels.layers import get_channel_layer

logger = logging.getLogger(__name__)

def gateway_group(gateway_id):
    return f"gw.{gateway_id}"


def user_group(user_id):
    return f"user.{user_id}"


def group_send(groups, message):
    layer = get_channel_layer()
    if layer is None:
        return
    try:
        for group in groups:
            async_to_sync(layer.group_send)(group, message)
    except Exception:  # noqa: BLE001 
        logger.exception("Realtime publish failed")


def notify_user_access_changed(user_id):
    from django.contrib.auth import get_user_model

    ids = [user_id, *get_user_model().objects.filter(parent_id=user_id).values_list("pk", flat=True)]
    group_send([user_group(i) for i in ids], {"type": "access.changed"})

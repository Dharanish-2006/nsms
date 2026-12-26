"""Who may see what.

Monitoring data belongs to plant owners. A plant owner sees a gateway (and so its machines,
alerts and plant) only while their assignment to it is "connected". Admins run the system
(approvals, assignments, connections); they do not see machine data, so every function here
returns nothing for them.
"""

from datetime import timedelta

from django.db.models import Q
from django.utils import timezone

from .models import ConnectionPeriod, Gateway, GatewayAssignment, Machine, Plant

CONNECTED = GatewayAssignment.Status.CONNECTED


def data_owner(user):
    """The owner whose mills, thresholds and settings this login works on: the owner themself,
    or for a sub-account the owner it belongs to."""
    return user.parent if user.parent_id else user


def is_viewer(user):
    """District / state owners: read-only, see every mill in their district or state."""
    return (
        user.role in ("district_owner", "state_owner")
        and user.status == "active"
        and user.is_active
        and bool(user.state)
        and (user.role == "state_owner" or bool(user.district))
    )


def _viewer_gateways(user):
    """Gateways in their area that are connected to an owner. A gateway nobody is connected to
    (a spare or test unit) is not a working mill, even when it carries the same plant name."""
    live = GatewayAssignment.objects.filter(status=CONNECTED).values("gateway_id")
    return Gateway.objects.select_related("plant").filter(
        plant__in=_viewer_plants(user), pk__in=live
    )


def _viewer_plants(user):
    qs = Plant.objects.filter(state=user.state)
    if user.role == "district_owner":
        qs = qs.filter(district=user.district)
    return qs


def _is_owner(user):
    if not (user.role == "user" and user.status == "active" and user.is_active):
        return False
    if user.parent_id:
        parent = user.parent
        return parent.role == "user" and parent.status == "active" and parent.is_active
    return True


def accessible_gateways(user):
    qs = Gateway.objects.select_related("plant")
    if is_viewer(user):
        return _viewer_gateways(user)
    if not _is_owner(user):
        return qs.none()
    return qs.filter(assignments__user=data_owner(user), assignments__status=CONNECTED)


def accessible_machines(user):
    qs = Machine.objects.select_related("gateway__plant")
    if is_viewer(user):
        return qs.filter(gateway__in=_viewer_gateways(user), configured=True)
    if not _is_owner(user):
        return qs.none()
    return qs.filter(
        gateway__assignments__user=data_owner(user),
        gateway__assignments__status=CONNECTED,
        configured=True,
    )


def accessible_plants(user):
    if is_viewer(user):
        return _viewer_plants(user).filter(gateways__in=_viewer_gateways(user)).distinct()
    if not _is_owner(user):
        return Plant.objects.none()
    return Plant.objects.filter(
        gateways__assignments__user=data_owner(user), gateways__assignments__status=CONNECTED
    ).distinct()


def accessible_gateway_ids(user):
    return list(accessible_gateways(user).values_list("pk", flat=True))


def connected_owner(gateway_id):
    return (
        GatewayAssignment.objects.filter(gateway_id=gateway_id, status=CONNECTED)
        .select_related("user")
        .values_list("user", flat=True)
        .first()
    )


_HOUR = timedelta(hours=1)


def window_q(user, *, gateway_field="machine__gateway", time_field="hour", pad=_HOUR):
    now = timezone.now()
    q = Q(pk__in=[])
    if is_viewer(user):
        # Same windows as the owner of each mill: data from while an owner was connected.
        periods = ConnectionPeriod.objects.filter(
            assignment__gateway__in=_viewer_gateways(user)
        ).select_related("assignment")
    else:
        periods = ConnectionPeriod.objects.filter(assignment__user=data_owner(user)).select_related(
            "assignment"
        )
    for p in periods:
        cond = Q(**{f"{gateway_field}_id": p.assignment.gateway_id, f"{time_field}__gt": p.start - pad})
        if p.end is not None:
            cond &= Q(**{f"{time_field}__lt": p.end})
        q |= cond
    return q


def current_period_starts(gateway_ids):
    rows = ConnectionPeriod.objects.filter(
        end__isnull=True, assignment__gateway_id__in=list(gateway_ids)
    ).values_list("assignment__gateway_id", "start")
    return dict(rows)

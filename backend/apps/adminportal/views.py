import secrets

from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import transaction
from django.db.models import Count, Q
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import serializers
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.models import AdminAuditLog, User
from apps.common.errors import ApiError
from apps.common.permissions import IsAdminRole
from apps.common.realtime import notify_user_access_changed
from apps.common.timeutil import to_ms
from apps.enquiries.models import Enquiry
from apps.plants import services
from apps.plants.locations import LOCATIONS, valid_location
from apps.plants.models import LIVE_STATUSES, Gateway, GatewayAssignment, Machine, Plant
from apps.telemetry.models import RawPayload
from apps.telemetry.publish import publish_machine_change
from apps.telemetry.views import MachineEditSerializer, apply_machine_edit

PAGE = 200
SUB_EMAIL_DOMAIN = "@sub-account.invalid"


class AdminView(APIView):
    permission_classes = [IsAdminRole]


def _person(u):
    return None if u is None else {"id": str(u.pk), "username": u.username, "fullName": u.full_name}


def user_row(u):
    return {
        "id": str(u.pk),
        "username": u.username,
        "fullName": u.full_name,
        "email": u.email,
        "status": u.status,
        "registeredAt": to_ms(u.date_joined),
        "decidedAt": to_ms(u.decided_at),
        "decidedBy": _person(u.decided_by),
        "rejectionReason": u.rejection_reason,
        "subAccountLimit": u.sub_account_limit,
        "subAccountCount": getattr(u, "sub_count", None) or u.sub_accounts.count(),
    }


def sub_row(u):
    return {
        "id": str(u.pk),
        "username": u.username,
        "fullName": u.full_name,
        "email": "" if u.email.endswith(SUB_EMAIL_DOMAIN) else u.email,
        "active": u.is_active,
        "createdAt": to_ms(u.date_joined),
        "signedIn": u.auth_tokens.exists(),
    }


def gateway_row(g, live=None, api_key=None):
    data = {
        "id": str(g.pk),
        "name": g.name,
        "serialNumber": g.serial_number,
        "verified": g.verified,
        "enabled": g.enabled,
        "availability": "assigned" if live else "available",
        "online": g.online,
        "lastSeenAt": to_ms(g.last_seen_at),
        "registeredAt": to_ms(g.created_at),
        "apiKeyPrefix": g.api_key_prefix,
        "assignmentId": live.pk if live else None,
        "assignedTo": _person(live.user) if live else None,
        "connection": live.status if live else None,
        "machineCount": g.machines.count(),
        "plant": g.plant.name,
    }
    if api_key:
        data["apiKey"] = api_key
    return data


def assignment_row(a):
    return {
        "id": a.pk,
        "user": _person(a.user),
        "gateway": {"id": str(a.gateway_id), "name": a.gateway.name, "serialNumber": a.gateway.serial_number},
        "status": a.status,
        "assignedAt": to_ms(a.assigned_at),
        "assignedBy": _person(a.assigned_by),
        "connectedAt": to_ms(a.connected_at),
        "connectedBy": _person(a.connected_by),
        "disconnectedAt": to_ms(a.disconnected_at),
        "disconnectedBy": _person(a.disconnected_by),
    }


def _live_by_gateway():
    rows = GatewayAssignment.objects.filter(status__in=LIVE_STATUSES).select_related("user")
    return {a.gateway_id: a for a in rows}


def _assignments():
    return GatewayAssignment.objects.select_related("user", "gateway", "assigned_by", "connected_by", "disconnected_by")


def _remarks(request):
    value = request.data.get("remarks", "") if isinstance(request.data, dict) else ""
    return value.strip()[:300] if isinstance(value, str) else ""


class DashboardView(AdminView):
    def get(self, request):
        owners = User.objects.filter(role=User.Role.USER, parent__isnull=True)
        live = _live_by_gateway()
        gateways = list(Gateway.objects.order_by("name"))
        return Response(
            {
                "pendingUsers": owners.filter(status=User.Status.PENDING).count(),
                "approvedUsers": owners.filter(status=User.Status.ACTIVE).count(),
                "registeredGateways": len(gateways),
                "disconnectedUsers": owners.filter(status=User.Status.ACTIVE)
                .exclude(gateway_assignments__status=GatewayAssignment.Status.CONNECTED)
                .distinct()
                .count(),
                "activeConnections": GatewayAssignment.objects.filter(status=GatewayAssignment.Status.CONNECTED).count(),
                "availableGateways": sum(1 for g in gateways if g.verified and g.pk not in live),
                "assignedGateways": len(live),
                "newEnquiries": Enquiry.objects.filter(status=Enquiry.Status.NEW).count(),
                "gateways": [gateway_row(g, live.get(g.pk)) for g in gateways],
            }
        )


class UserListView(AdminView):
    def get(self, request):
        users = (
            User.objects.filter(role=User.Role.USER, parent__isnull=True)
            .select_related("decided_by")
            .annotate(sub_count=Count("sub_accounts"))
        )
        users = users.order_by("-date_joined", "-pk")
        status = request.query_params.get("status")
        if status:
            if status not in User.Status.values:
                raise ApiError("Unknown status.", 422, "validation")
            users = users.filter(status=status)
        q = request.query_params.get("q", "").strip()
        if q:
            users = users.filter(
                Q(username__icontains=q) | Q(full_name__icontains=q) | Q(email__icontains=q)
            )
        return Response([user_row(u) for u in users[:PAGE]])


class RejectSerializer(serializers.Serializer):
    reason = serializers.CharField(max_length=300, required=False, allow_blank=True, default="")


def _decide(request, pk, *, approve):
    with transaction.atomic():
        user = get_object_or_404(User.objects.select_for_update(), pk=pk, role=User.Role.USER, parent__isnull=True)
        if user.status != User.Status.PENDING:
            raise ApiError("This request has already been decided.", 409, "already_decided")
        reason = ""
        if not approve:
            s = RejectSerializer(data=request.data)
            s.is_valid(raise_exception=True)
            reason = s.validated_data["reason"].strip()
        user.status = User.Status.ACTIVE if approve else User.Status.REJECTED
        user.decided_at, user.decided_by, user.rejection_reason = timezone.now(), request.user, reason
        user.save(update_fields=["status", "decided_at", "decided_by", "rejection_reason"])
        AdminAuditLog.record(
            request.user,
            AdminAuditLog.Action.USER_APPROVED if approve else AdminAuditLog.Action.USER_REJECTED,
            "user", user.pk, reason,
        )  # fmt: skip
    return user


class UserApproveView(AdminView):
    def post(self, request, pk):
        return Response(user_row(_decide(request, pk, approve=True)))


class UserRejectView(AdminView):
    def post(self, request, pk):
        return Response(user_row(_decide(request, pk, approve=False)))


class GatewayListView(AdminView):
    def get(self, request):
        gateways = Gateway.objects.order_by("name")
        q = request.query_params.get("q", "").strip()
        if q:
            gateways = gateways.filter(Q(name__icontains=q) | Q(serial_number__icontains=q))
        verified = request.query_params.get("verified")
        if verified in ("true", "false"):
            gateways = gateways.filter(verified=verified == "true")
        live = _live_by_gateway()
        rows = [gateway_row(g, live.get(g.pk)) for g in gateways[:PAGE]]
        availability = request.query_params.get("availability")
        if availability in ("available", "assigned"):
            rows = [r for r in rows if r["availability"] == availability]
        return Response(rows)


class GatewayPlantSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=100, trim_whitespace=True)


class GatewayPlantView(AdminView):

    @transaction.atomic
    def put(self, request, pk):
        gateway = get_object_or_404(Gateway.objects.select_for_update().select_related("plant"), pk=pk)
        s = GatewayPlantSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        name = " ".join(s.validated_data["name"].split())
        if not name:
            raise ApiError("Enter a plant name.", 422, "validation")
        plant = Plant.objects.filter(name__iexact=name).first() or Plant.objects.create(name=name)
        if plant.pk != gateway.plant_id:
            old = gateway.plant
            gateway.plant = plant
            gateway.save(update_fields=["plant"])
            if not old.gateways.exists():
                old.delete()
            AdminAuditLog.record(
                request.user, AdminAuditLog.Action.GATEWAY_PLANT_SET, "gateway", gateway.pk, f"{old.name} -> {plant.name}"
            )
            live = _live_by_gateway().get(gateway.pk)
            if live:
                transaction.on_commit(lambda: notify_user_access_changed(live.user_id))
        return Response(gateway_row(gateway, _live_by_gateway().get(gateway.pk)))


class GatewayRotateKeyView(AdminView):
    @transaction.atomic
    def post(self, request, pk):
        gateway = get_object_or_404(Gateway.objects.select_for_update(), pk=pk)
        raw = gateway.rotate_key()
        gateway.save(update_fields=["api_key_prefix", "api_key_hash"])
        AdminAuditLog.record(request.user, AdminAuditLog.Action.GATEWAY_KEY_ROTATED, "gateway", gateway.pk, _remarks(request))
        return Response(gateway_row(gateway, _live_by_gateway().get(gateway.pk), api_key=raw))


class AssignSerializer(serializers.Serializer):
    userId = serializers.IntegerField()
    gatewayId = serializers.UUIDField()


class AssignmentListView(AdminView):
    def get(self, request):
        qs = _assignments()
        status = request.query_params.get("status")
        if status:
            if status not in GatewayAssignment.Status.values:
                raise ApiError("Unknown status.", 422, "validation")
            qs = qs.filter(status=status)
        for param, field in (("userId", "user_id"), ("gatewayId", "gateway_id")):
            value = request.query_params.get(param)
            if value:
                try:
                    qs = qs.filter(**{field: value})
                except (ValueError, TypeError, Exception):  # noqa: BLE001 
                    raise ApiError(f"{param} is not valid.", 422, "validation") from None
        q = request.query_params.get("q", "").strip()
        if q:
            qs = qs.filter(
                Q(user__username__icontains=q) | Q(user__full_name__icontains=q)
                | Q(gateway__name__icontains=q) | Q(gateway__serial_number__icontains=q)
            )  # fmt: skip
        return Response([assignment_row(a) for a in qs[:PAGE]])

    def post(self, request):
        s = AssignSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        a = services.assign(request.user, s.validated_data["userId"], s.validated_data["gatewayId"], _remarks(request))
        return Response(assignment_row(_assignments().get(pk=a.pk)), status=201)


class AssignmentConnectView(AdminView):
    def post(self, request, pk):
        a = services.connect(request.user, pk, _remarks(request))
        return Response(assignment_row(_assignments().get(pk=a.pk)))


class AssignmentDisconnectView(AdminView):
    def post(self, request, pk):
        a = services.disconnect(request.user, pk, _remarks(request))
        return Response(assignment_row(_assignments().get(pk=a.pk)))


class AuditLogView(AdminView):
    def get(self, request):
        qs = AdminAuditLog.objects.all()
        action = request.query_params.get("action")
        if action:
            qs = qs.filter(action=action)
        try:
            limit = min(int(request.query_params.get("limit", 100)), 500)
        except ValueError:
            limit = 100
        return Response(
            [
                {
                    "id": e.pk,
                    "admin": e.admin_username,
                    "action": e.action,
                    "targetType": e.target_type,
                    "targetId": e.target_id,
                    "remarks": e.remarks,
                    "timestamp": to_ms(e.timestamp),
                }
                for e in qs[:limit]
            ]
        )


def machine_row(m):
    state = getattr(m, "state", None)
    return {
        "id": m.pk,
        "meterId": m.meter_id,
        "name": m.name,
        "type": m.type,
        "ratedKw": m.rated_kw,
        "configured": m.configured,
        "lastSeenAt": to_ms(state.received_at) if state else None,
    }


class GatewayMachinesView(AdminView):
    def get(self, request, pk):
        gateway = get_object_or_404(Gateway, pk=pk)
        machines = gateway.machines.select_related("state").order_by("configured", "position", "meter_id")
        return Response({"gateway": gateway_row(gateway, _live_by_gateway().get(gateway.pk)), "machines": [machine_row(m) for m in machines]})


class GatewayRawView(AdminView):
    def get(self, request, pk):
        gateway = get_object_or_404(Gateway, pk=pk)
        try:
            after = int(request.query_params.get("after", 0))
        except ValueError:
            after = 0
        rows = RawPayload.objects.filter(gateway=gateway, id__gt=after).order_by("-id")[:50]
        items = [
            {
                "id": r.id, "receivedAt": to_ms(r.received_at), "source": r.source,
                "accepted": r.accepted, "rejected": r.rejected, "payload": r.payload,
            }
            for r in rows
        ]  # fmt: skip
        return Response({"items": items, "lastSeenAt": to_ms(gateway.last_seen_at) if gateway.last_seen_at else None})


class MachineEditView(AdminView):
    def put(self, request, pk):
        machine = get_object_or_404(Machine.objects.select_related("gateway"), pk=pk)
        s = MachineEditSerializer(data=request.data, partial=True)
        s.is_valid(raise_exception=True)
        d = {k: v for k, v in s.validated_data.items() if k != "onThresholdKw"}
        machine = apply_machine_edit(machine, d)
        publish_machine_change(machine)
        AdminAuditLog.record(
            request.user, AdminAuditLog.Action.MACHINE_CONFIGURED, "machine", machine.pk,
            f"{machine.gateway.serial_number or machine.gateway.name} meter {machine.meter_id}: " + ", ".join(sorted(d)),
        )  # fmt: skip
        return Response(machine_row(Machine.objects.select_related("state").get(pk=machine.pk)))

    patch = put


def _owner_or_404(pk):
    return get_object_or_404(
        User.objects.select_for_update(),
        pk=pk, role=User.Role.USER, parent__isnull=True, status=User.Status.ACTIVE,
    )  # fmt: skip


_PW_CHARS = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789"


def _generate_password(user):
    while True:
        raw = "".join(secrets.choice(_PW_CHARS) for _ in range(10))
        if any(c.isdigit() for c in raw) and any(c.islower() for c in raw) and any(c.isupper() for c in raw):
            try:
                validate_password(raw, user)
            except DjangoValidationError:
                continue
            return raw


def _generate_username(owner):
    base = owner.username
    n = owner.sub_accounts.count() + 1
    while User.objects.filter(username__iexact=f"{base}.{n}").exists():
        n += 1
    return f"{base}.{n}"


def _check_password(raw, user):
    try:
        validate_password(raw, user)
    except DjangoValidationError as exc:
        raise serializers.ValidationError({"password": list(exc.messages)}) from None


class SubAccountCreateSerializer(serializers.Serializer):
    username = serializers.RegexField(r"^[\w.@+-]{3,150}$", max_length=150, required=False)
    fullName = serializers.CharField(max_length=150, required=False, allow_blank=True, default="")
    email = serializers.EmailField(required=False, allow_blank=True, default="")
    password = serializers.CharField(max_length=256, trim_whitespace=False, required=False)


class SubAccountEditSerializer(serializers.Serializer):
    fullName = serializers.CharField(max_length=150, required=False)
    active = serializers.BooleanField(required=False)
    password = serializers.CharField(max_length=256, trim_whitespace=False, required=False)
    generatePassword = serializers.BooleanField(required=False)


class SubAccountLimitSerializer(serializers.Serializer):
    limit = serializers.IntegerField(min_value=0, max_value=50)


class OwnerSubAccountsView(AdminView):
    def get(self, request, pk):
        owner = get_object_or_404(User, pk=pk, role=User.Role.USER, parent__isnull=True)
        subs = owner.sub_accounts.order_by("date_joined", "pk")
        return Response(
            {"limit": owner.sub_account_limit, "accounts": [sub_row(u) for u in subs]}
        )

    @transaction.atomic
    def post(self, request, pk):
        owner = _owner_or_404(pk)
        s = SubAccountCreateSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        d = s.validated_data
        if owner.sub_accounts.count() >= owner.sub_account_limit:
            raise ApiError(
                "This owner has no sub-accounts left. Raise their sub-account count first.",
                409, "sub_account_limit",
            )  # fmt: skip
        username = d.get("username") or _generate_username(owner)
        if User.objects.filter(username__iexact=username).exists():
            raise ApiError("That username is already taken.", 409, "username_taken")
        email = d["email"].strip().lower() or f"{username.lower()}{SUB_EMAIL_DOMAIN}"
        if User.objects.filter(email__iexact=email).exists():
            raise ApiError("An account with that email already exists.", 409, "email_taken")
        sub = User(
            username=username,
            email=email,
            full_name=d["fullName"].strip(),
            role=User.Role.USER,
            requested_role=owner.requested_role,
            status=User.Status.ACTIVE,
            parent=owner,
            decided_at=timezone.now(),
            decided_by=request.user,
        )
        password = d.get("password")
        if password:
            _check_password(password, sub)
        else:
            password = _generate_password(sub)
        sub.set_password(password)
        sub.save()
        AdminAuditLog.record(
            request.user, AdminAuditLog.Action.SUB_ACCOUNT_CREATED, "user", sub.pk,
            f"{sub.username} under {owner.username}",
        )  # fmt: skip
        return Response({**sub_row(sub), "password": password}, status=201)


class OwnerSubAccountLimitView(AdminView):
    @transaction.atomic
    def put(self, request, pk):
        owner = _owner_or_404(pk)
        s = SubAccountLimitSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        limit = s.validated_data["limit"]
        if limit < owner.sub_accounts.count():
            raise ApiError(
                "This owner already has more sub-accounts than that. Remove some first.",
                409, "sub_account_limit",
            )  # fmt: skip
        owner.sub_account_limit = limit
        owner.save(update_fields=["sub_account_limit"])
        AdminAuditLog.record(
            request.user, AdminAuditLog.Action.SUB_ACCOUNT_LIMIT_SET, "user", owner.pk,
            f"{owner.username}: {limit}",
        )  # fmt: skip
        return Response({"limit": limit})


class SubAccountView(AdminView):
    @transaction.atomic
    def patch(self, request, pk):
        sub = get_object_or_404(User.objects.select_for_update(), pk=pk, parent__isnull=False)
        s = SubAccountEditSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        d = s.validated_data
        changed = []
        if "fullName" in d:
            sub.full_name = d["fullName"].strip()
            changed.append("name")
        if "active" in d:
            sub.is_active = d["active"]
            changed.append("enabled" if d["active"] else "disabled")
        new_password = None
        if d.get("generatePassword"):
            new_password = _generate_password(sub)
        elif "password" in d:
            _check_password(d["password"], sub)
            new_password = d["password"]
        if new_password:
            sub.set_password(new_password)
            changed.append("password")
        sub.save()
        if new_password or d.get("active") is False:
            sub.auth_tokens.all().delete()
            notify_user_access_changed(sub.pk)
        AdminAuditLog.record(
            request.user, AdminAuditLog.Action.SUB_ACCOUNT_UPDATED, "user", sub.pk,
            f"{sub.username}: {', '.join(changed)}",
        )  # fmt: skip
        out = sub_row(sub)
        if d.get("generatePassword"):
            out["password"] = new_password
        return Response(out)

    put = patch

    @transaction.atomic
    def delete(self, request, pk):
        sub = get_object_or_404(User.objects.select_for_update(), pk=pk, parent__isnull=False)
        sub_id, name = sub.pk, sub.username
        sub.delete()
        AdminAuditLog.record(
            request.user, AdminAuditLog.Action.SUB_ACCOUNT_REMOVED, "user", sub_id, name
        )
        transaction.on_commit(lambda: notify_user_access_changed(sub_id))
        return Response(status=204)


VIEWER_ROLES = (User.Role.DISTRICT_OWNER, User.Role.STATE_OWNER)


def viewer_row(u):
    return {
        "id": str(u.pk),
        "username": u.username,
        "fullName": u.full_name,
        "email": "" if u.email.endswith(SUB_EMAIL_DOMAIN) else u.email,
        "role": u.role,
        "state": u.state,
        "district": u.district,
        "active": u.is_active,
        "createdAt": to_ms(u.date_joined),
        "signedIn": u.auth_tokens.exists(),
    }


def _check_scope(role, state, district):
    if not valid_location(state, district if role == User.Role.DISTRICT_OWNER else ""):
        raise ApiError("Choose a state and district from the list.", 422, "validation")
    if role == User.Role.DISTRICT_OWNER and not district:
        raise ApiError("Choose a district.", 422, "validation")


class ViewerCreateSerializer(serializers.Serializer):
    role = serializers.ChoiceField(VIEWER_ROLES)
    username = serializers.RegexField(r"^[\w.@+-]{3,150}$", max_length=150)
    fullName = serializers.CharField(max_length=150, required=False, allow_blank=True, default="")
    email = serializers.EmailField(required=False, allow_blank=True, default="")
    password = serializers.CharField(max_length=256, trim_whitespace=False)
    state = serializers.CharField(max_length=60)
    district = serializers.CharField(max_length=60, required=False, allow_blank=True, default="")


class ViewerEditSerializer(serializers.Serializer):
    fullName = serializers.CharField(max_length=150, required=False)
    active = serializers.BooleanField(required=False)
    password = serializers.CharField(max_length=256, trim_whitespace=False, required=False)
    state = serializers.CharField(max_length=60, required=False)
    district = serializers.CharField(max_length=60, required=False, allow_blank=True)


class ViewerListView(AdminView):
    def get(self, request):
        users = User.objects.filter(role__in=VIEWER_ROLES).order_by("role", "state", "district", "username")
        return Response(
            {
                "locations": LOCATIONS,
                "accounts": [viewer_row(u) for u in users],
            }
        )

    @transaction.atomic
    def post(self, request):
        s = ViewerCreateSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        d = s.validated_data
        district = d["district"] if d["role"] == User.Role.DISTRICT_OWNER else ""
        _check_scope(d["role"], d["state"], district)
        if User.objects.filter(username__iexact=d["username"]).exists():
            raise ApiError("That username is already taken.", 409, "username_taken")
        email = d["email"].strip().lower() or f"{d['username'].lower()}{SUB_EMAIL_DOMAIN}"
        if User.objects.filter(email__iexact=email).exists():
            raise ApiError("An account with that email already exists.", 409, "email_taken")
        u = User(
            username=d["username"], email=email, full_name=d["fullName"].strip(),
            role=d["role"], requested_role=User.Role.USER, status=User.Status.ACTIVE,
            state=d["state"], district=district,
            decided_at=timezone.now(), decided_by=request.user,
        )  # fmt: skip
        _check_password(d["password"], u)
        u.set_password(d["password"])
        u.save()
        AdminAuditLog.record(
            request.user, AdminAuditLog.Action.VIEWER_CREATED, "user", u.pk,
            f"{u.username}: {u.role} {district or d['state']}",
        )  # fmt: skip
        return Response(viewer_row(u), status=201)


class ViewerView(AdminView):
    @transaction.atomic
    def patch(self, request, pk):
        u = get_object_or_404(User.objects.select_for_update(), pk=pk, role__in=VIEWER_ROLES)
        s = ViewerEditSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        d = s.validated_data
        changed = []
        if "fullName" in d:
            u.full_name = d["fullName"].strip()
            changed.append("name")
        if "state" in d or "district" in d:
            state = d.get("state", u.state)
            district = d.get("district", u.district) if u.role == User.Role.DISTRICT_OWNER else ""
            _check_scope(u.role, state, district)
            u.state, u.district = state, district
            changed.append("area")
        if "active" in d:
            u.is_active = d["active"]
            changed.append("enabled" if d["active"] else "disabled")
        if "password" in d:
            _check_password(d["password"], u)
            u.set_password(d["password"])
            changed.append("password")
        u.save()
        if "password" in d or d.get("active") is False:
            u.auth_tokens.all().delete()
        if "state" in d or "district" in d or "password" in d or d.get("active") is False:
            notify_user_access_changed(u.pk)
        AdminAuditLog.record(
            request.user, AdminAuditLog.Action.VIEWER_UPDATED, "user", u.pk,
            f"{u.username}: {', '.join(changed)}",
        )  # fmt: skip
        return Response(viewer_row(u))

    put = patch

    @transaction.atomic
    def delete(self, request, pk):
        u = get_object_or_404(User.objects.select_for_update(), pk=pk, role__in=VIEWER_ROLES)
        uid, name = u.pk, u.username
        u.delete()
        AdminAuditLog.record(request.user, AdminAuditLog.Action.VIEWER_REMOVED, "user", uid, name)
        transaction.on_commit(lambda: notify_user_access_changed(uid))
        return Response(status=204)


class PlantLocationSerializer(serializers.Serializer):
    state = serializers.CharField(max_length=60, allow_blank=True)
    district = serializers.CharField(max_length=60, allow_blank=True, required=False, default="")


class PlantListAdminView(AdminView):
    def get(self, request):
        plants = Plant.objects.annotate(n=Count("gateways")).filter(n__gt=0).order_by("name")
        live = {}
        for a in GatewayAssignment.objects.filter(status__in=LIVE_STATUSES).select_related("user", "gateway"):
            live.setdefault(a.gateway.plant_id, a.user)
        return Response(
            {
                "locations": LOCATIONS,
                "plants": [
                    {
                        "id": p.pk,
                        "name": p.name,
                        "state": p.state,
                        "district": p.district,
                        "gateways": p.n,
                        "owner": _person(live.get(p.pk)),
                    }
                    for p in plants
                ],
            }
        )


class PlantLocationView(AdminView):
    @transaction.atomic
    def put(self, request, pk):
        plant = get_object_or_404(Plant.objects.select_for_update(), pk=pk)
        s = PlantLocationSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        state, district = s.validated_data["state"], s.validated_data["district"]
        if state or district:
            if not (state and district and valid_location(state, district)):
                raise ApiError("Choose a state and district from the list.", 422, "validation")
        old = f"{plant.district or '-'}, {plant.state or '-'}"
        plant.state, plant.district = state, district
        plant.save(update_fields=["state", "district"])
        AdminAuditLog.record(
            request.user, AdminAuditLog.Action.PLANT_LOCATION_SET, "plant", plant.pk,
            f"{plant.name}: {old} -> {district or '-'}, {state or '-'}",
        )  # fmt: skip
        for uid in User.objects.filter(role__in=VIEWER_ROLES, is_active=True).values_list("pk", flat=True):
            transaction.on_commit(lambda uid=uid: notify_user_access_changed(uid))
        return Response({"id": plant.pk, "name": plant.name, "state": state, "district": district})

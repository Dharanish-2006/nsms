from django.db import transaction
from django.db.models import Case, IntegerField, Value, When
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.common import push
from apps.common.permissions import IsPlantOwner
from apps.plants.access import accessible_machines

from . import autoreport, engine
from .dispatch import dispatch, refresh_all_dashboards
from .defaults import ensure_default_thresholds
from .models import Alert, NotificationSettings, PhoneNumber, PushDevice, Threshold
from .serializers import (
    NotificationsSerializer,
    PhoneSerializer,
    ThresholdSerializer,
    alert_json,
    notifications_json,
    phone_json,
    threshold_json,
)

RECOVERED_KEPT = 100


def alerts_for(user, plant=None):
    machines = accessible_machines(user)
    if plant:
        machines = machines.filter(gateway__plant__name=plant)
    qs = Alert.objects.filter(machine__in=machines, threshold__owner=user).select_related("machine__gateway__plant")
    active = qs.filter(status=Alert.Status.ACTIVE).order_by("-since")
    recovered = qs.filter(status=Alert.Status.RECOVERED).order_by("-recovered_at")[:RECOVERED_KEPT]
    return [alert_json(a) for a in [*active, *recovered]]


class OwnerView(APIView):
    permission_classes = [IsPlantOwner]

    def get_serializer_context(self):
        return {"user": self.request.user}


class AlertListView(OwnerView):
    def get(self, request):
        return Response(alerts_for(request.user, request.query_params.get("plant")))


def _after_threshold_change(user):
    events = engine.reevaluate_owner(user)
    transaction.on_commit(lambda: (dispatch(events), refresh_all_dashboards(user)))


class ThresholdListView(OwnerView):
    def get(self, request):
        ensure_default_thresholds(request.user.pk)
        return Response([threshold_json(t) for t in Threshold.objects.filter(owner=request.user).order_by("pk")])

    @transaction.atomic
    def post(self, request):
        s = ThresholdSerializer(data=request.data, context=self.get_serializer_context())
        s.is_valid(raise_exception=True)
        d = s.validated_data
        s.check_unique(d)
        t = Threshold.objects.create(
            owner=request.user, param=d["param"], machine=d["machine"], limit=d["limit"]
        )
        _after_threshold_change(request.user)
        return Response(threshold_json(t), status=201)


class ThresholdDetailView(OwnerView):
    @transaction.atomic
    def put(self, request, pk):
        t = get_object_or_404(Threshold, pk=pk, owner=request.user)
        s = ThresholdSerializer(data=request.data, context=self.get_serializer_context())
        s.is_valid(raise_exception=True)
        d = s.validated_data
        s.check_unique(d, exclude_pk=t.pk)
        t.param, t.machine, t.limit = d["param"], d["machine"], d["limit"]
        t.save()
        _after_threshold_change(request.user)
        return Response(threshold_json(t))

    @transaction.atomic
    def delete(self, request, pk):
        get_object_or_404(Threshold, pk=pk, owner=request.user).delete()
        _after_threshold_change(request.user)
        return Response(status=204)


class PhoneListView(OwnerView):
    def get(self, request):
        return Response([phone_json(p) for p in PhoneNumber.objects.filter(owner=request.user).order_by("pk")])

    def post(self, request):
        s = PhoneSerializer(data=request.data, context=self.get_serializer_context())
        s.is_valid(raise_exception=True)
        s.check_unique(s.validated_data["digits"])
        p = PhoneNumber.objects.create(owner=request.user, **s.validated_data)
        return Response(phone_json(p), status=201)


class PhoneDetailView(OwnerView):
    def put(self, request, pk):
        p = get_object_or_404(PhoneNumber, pk=pk, owner=request.user)
        s = PhoneSerializer(data=request.data, context=self.get_serializer_context())
        s.is_valid(raise_exception=True)
        s.check_unique(s.validated_data["digits"], exclude_pk=p.pk)
        p.digits, p.label = s.validated_data["digits"], s.validated_data["label"]
        p.save()
        return Response(phone_json(p))

    def delete(self, request, pk):
        get_object_or_404(PhoneNumber, pk=pk, owner=request.user).delete()
        return Response(status=204)


class NotificationSettingsView(OwnerView):
    def get(self, request):
        n, _ = NotificationSettings.objects.get_or_create(owner=request.user)
        return Response(notifications_json(n))

    def put(self, request):
        s = NotificationsSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        d = s.validated_data
        n, _ = NotificationSettings.objects.get_or_create(owner=request.user)
        was = (n.auto_reports, n.report_frequency)
        n.alerts_enabled = d["alertsEnabled"]
        n.auto_reports = d["autoReports"]
        n.report_frequency = d["reportFrequency"]
        if n.auto_reports and (n.auto_reports, n.report_frequency) != was:
            # Turned on (or the schedule changed): start with the next period, not a report for
            # a period that has already ended.
            n.last_report_key = autoreport.current_period(n.report_frequency).key
        n.save()
        return Response(notifications_json(n))


class PushConfigView(OwnerView):
    """What the app needs to subscribe this device."""

    def get(self, request):
        return Response({**push.public_config(), "devices": PushDevice.objects.filter(owner=request.user).count()})


class PushSubscribeView(OwnerView):
    def post(self, request):
        d = request.data
        kind = d.get("kind", PushDevice.Kind.WEBPUSH)
        if kind == PushDevice.Kind.FCM:
            endpoint, p256dh, auth = str(d.get("token") or ""), "", ""
        elif kind == PushDevice.Kind.WEBPUSH:
            sub = d.get("subscription") or {}
            keys = sub.get("keys") or {}
            endpoint, p256dh, auth = str(sub.get("endpoint") or ""), str(keys.get("p256dh") or ""), str(keys.get("auth") or "")
            if not (p256dh and auth):
                raise ValidationError({"subscription": "Missing keys."})
        else:
            raise ValidationError({"kind": "Unknown kind."})
        if kind == PushDevice.Kind.WEBPUSH and not push.is_push_service_url(endpoint):
            # The server POSTs to this address, so it must be a real browser push service
            # (otherwise an owner could aim the server at internal addresses).
            raise ValidationError({"subscription": "Invalid endpoint."})
        if not endpoint or len(endpoint) > 2000:
            raise ValidationError({"subscription": "Invalid endpoint."})
        # A browser keeps one endpoint: if another account used it before, it moves to this one.
        PushDevice.objects.update_or_create(
            endpoint=endpoint,
            defaults={
                "owner": request.user,
                "kind": kind,
                "p256dh": p256dh,
                "auth": auth,
                "label": str(d.get("label") or request.META.get("HTTP_USER_AGENT", ""))[:120],
            },
        )
        return Response({"ok": True, "devices": PushDevice.objects.filter(owner=request.user).count()}, status=201)


class PushUnsubscribeView(OwnerView):
    def post(self, request):
        endpoint = str(request.data.get("endpoint") or request.data.get("token") or "")
        PushDevice.objects.filter(owner=request.user, endpoint=endpoint).delete()
        return Response(status=204)


class PushTestView(OwnerView):
    def post(self, request):
        try:
            delay = min(max(int(request.data.get("delay") or 0), 0), 30)
        except (TypeError, ValueError):
            delay = 0
        if delay:
            # Lets the person close the app first: Android shows no pop-up while it is open.
            import threading

            owner_id = request.user.pk
            threading.Timer(
                delay,
                push.send_to_owner,
                args=(owner_id, "Test notification", "Alerts from your mill will appear like this."),
                kwargs={"tag": "test"},
            ).start()
            return Response({"sent": PushDevice.objects.filter(owner_id=owner_id).count(), "delayed": delay})
        sent = push.send_to_owner(
            request.user.pk,
            "Test notification",
            "Alerts from your mill will appear like this.",
            tag="test",
        )
        return Response({"sent": sent})

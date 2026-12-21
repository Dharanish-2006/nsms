"""Guards that fail the build if a new endpoint is left open by accident."""

from django.conf import settings
from django.urls import URLPattern, URLResolver, get_resolver
from rest_framework.permissions import AllowAny

# Endpoints that are meant to be reachable without signing in (each has its own secret or throttle).
PUBLIC = {
    "LoginView", "OtpSendView", "OtpVerifyView", "RegisterView",
    "IngestView", "IotIngestView", "GatewayProvisionView", "ContactView",
    "PackagesView", "OrderCreateView", "OrderVerifyView", "RazorpayWebhookView",  # webhook: signature-checked
}  # fmt: skip


def _views(patterns=None, prefix=""):
    for p in patterns if patterns is not None else get_resolver().url_patterns:
        if isinstance(p, URLResolver):
            yield from _views(p.url_patterns, prefix + str(p.pattern))
        elif isinstance(p, URLPattern):
            cls = getattr(p.callback, "cls", None)
            if cls is not None:
                yield prefix + str(p.pattern), cls


def test_every_api_view_requires_sign_in_unless_listed_public():
    seen = list(_views())
    assert len(seen) > 40
    for route, cls in seen:
        if not route.startswith("api/") or cls.__name__ in PUBLIC:
            continue
        perms = cls.permission_classes
        assert AllowAny not in perms, f"{route} ({cls.__name__}) is open to everyone"
        assert cls.authentication_classes, f"{route} ({cls.__name__}) has no authentication"


def test_public_endpoints_are_throttled_or_secret_protected():
    for route, cls in _views():
        if cls.__name__ in {"LoginView", "OtpSendView", "OtpVerifyView", "RegisterView", "GatewayProvisionView", "ContactView", "OrderCreateView", "OrderVerifyView"}:
            assert getattr(cls, "throttle_scope", None), f"{route} has no rate limit"


def test_django_admin_is_off_by_default_in_production(client):
    assert settings.ADMIN_ENABLED is False or settings.DEBUG
    from django.conf import settings as s

    if not s.ADMIN_ENABLED:
        assert client.get("/django-admin/login/").status_code == 404


def test_maintenance_prunes_old_alert_history(operator, gateway, machines):
    from datetime import timedelta

    from django.utils import timezone

    from apps.alerts.models import AlertEvent
    from apps.telemetry.management.commands.run_maintenance import run_once

    def event(days):
        return AlertEvent.objects.create(
            owner=operator, machine=machines["sheller-1"], param="overVoltage", kind="raised",
            reading=260, limit_value=250, occurred_at=timezone.now() - timedelta(days=days),
        )  # fmt: skip

    old, recent = event(450), event(10)
    run_once()
    assert list(AlertEvent.objects.values_list("pk", flat=True)) == [recent.pk]
    assert old.pk != recent.pk

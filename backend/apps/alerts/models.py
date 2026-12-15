from django.conf import settings
from django.db import models
from django.utils import timezone

from apps.plants.models import Machine


class Threshold(models.Model):
    class Param(models.TextChoices):
        POWER_FACTOR = "powerFactor"
        OVER_VOLTAGE = "overVoltage"
        UNDER_VOLTAGE = "underVoltage"
        OVER_CURRENT = "overCurrent"
        MOTOR_OVERLOAD = "motorOverload"
        NO_PADDY = "noPaddyRunning"

    owner = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.CASCADE, related_name="thresholds")
    param = models.CharField(max_length=24, choices=Param.choices)
    machine = models.ForeignKey(Machine, null=True, blank=True, on_delete=models.CASCADE, related_name="thresholds")
    limit = models.FloatField()

    def __str__(self):
        return f"{self.param} {self.machine_id or 'all'}"


class PhoneNumber(models.Model):
    owner = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.CASCADE, related_name="phone_numbers")
    digits = models.CharField(max_length=10)
    label = models.CharField(max_length=60, blank=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["owner", "digits"], name="unique_phone_per_owner")]

    def __str__(self):
        return f"{self.label or 'Contact'} {self.digits}"


class Alert(models.Model):
    class Status(models.TextChoices):
        ACTIVE = "active"
        RECOVERED = "recovered"

    threshold = models.ForeignKey(Threshold, on_delete=models.CASCADE, related_name="alerts")
    machine = models.ForeignKey(Machine, on_delete=models.CASCADE, related_name="alerts")
    param = models.CharField(max_length=24)
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.ACTIVE)
    reading = models.FloatField()
    limit_value = models.FloatField()
    since = models.DateTimeField(default=timezone.now)
    recovered_at = models.DateTimeField(null=True, blank=True)
    notified_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["threshold", "machine"], name="unique_alert_per_threshold_machine")]
        indexes = [models.Index(fields=["status", "-since"])]

    @property
    def key(self):
        return f"t{self.threshold_id}:{self.machine_id}"


class AlertEvent(models.Model):
    class Kind(models.TextChoices):
        RAISED = "raised"
        ESCALATED = "escalated"
        DEESCALATED = "deescalated"
        RECOVERED = "recovered"

    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="alert_events")
    threshold = models.ForeignKey(Threshold, null=True, blank=True, on_delete=models.SET_NULL, related_name="events")
    machine = models.ForeignKey(Machine, on_delete=models.CASCADE, related_name="alert_events")
    param = models.CharField(max_length=24)
    kind = models.CharField(max_length=12, choices=Kind.choices)
    reading = models.FloatField()
    limit_value = models.FloatField()
    occurred_at = models.DateTimeField(default=timezone.now, db_index=True)

    class Meta:
        indexes = [
            models.Index(fields=["owner", "machine", "occurred_at"]),
            models.Index(fields=["machine", "param", "occurred_at"]),
        ]


class NotificationSettings(models.Model):
    class Frequency(models.TextChoices):
        DAY = "day"
        WEEK = "week"
        MONTH = "month"

    owner = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="notification_settings")
    alerts_enabled = models.BooleanField(default=True)
    auto_reports = models.BooleanField(default=False)
    report_frequency = models.CharField(max_length=10, choices=Frequency.choices, default=Frequency.DAY)
    last_report_key = models.CharField(max_length=20, blank=True)
    # True once the default alert limits were created for this owner (so a deleted one stays deleted).
    defaults_seeded = models.BooleanField(default=False)


class PushDevice(models.Model):
    """A phone or browser that receives alert notifications for its owner."""

    class Kind(models.TextChoices):
        WEBPUSH = "webpush"  # browser / installed PWA
        FCM = "fcm"  # Android app (Firebase Cloud Messaging)

    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="push_devices")
    kind = models.CharField(max_length=10, choices=Kind.choices)
    # The browser's push endpoint URL, or the FCM registration token.
    endpoint = models.TextField(unique=True)
    p256dh = models.CharField(max_length=200, blank=True)
    auth = models.CharField(max_length=100, blank=True)
    label = models.CharField(max_length=120, blank=True)
    created_at = models.DateTimeField(default=timezone.now)
    last_sent_at = models.DateTimeField(null=True, blank=True)

    def __str__(self):
        return f"{self.kind} device of {self.owner_id}"

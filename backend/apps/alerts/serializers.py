from rest_framework import serializers

from apps.common.errors import ApiError
from apps.common.timeutil import to_ms
from apps.plants.access import accessible_machines

from .models import NotificationSettings, PhoneNumber, Threshold

# Allowed (min, max) for each alert type's limit, with the wording used in the error.
LIMIT_RANGES = {
    "powerFactor": (0, 1, "Power factor limit must be above 0 and at most 1."),
    "overVoltage": (1, 1000, "Voltage limit must be between 1 and 1000 V."),
    "underVoltage": (1, 1000, "Voltage limit must be between 1 and 1000 V."),
    "overCurrent": (0, 10000, "Current limit must be above 0 and at most 10000 A."),
    "motorOverload": (1, 300, "Motor load limit must be between 1 and 300 %."),
    "noPaddyRunning": (1, 100, "Motor load limit must be between 1 and 100 %."),
}


def alert_json(alert):
    machine = alert.machine
    return {
        "key": alert.key,
        "thresholdId": str(alert.threshold_id),
        "machineId": machine.pk,
        "machineName": machine.name,
        "plant": machine.gateway.plant.name,
        "param": alert.param,
        "status": alert.status,
        "reading": round(alert.reading, 3),
        "limit": alert.limit_value,
        "since": to_ms(alert.since),
        "recoveredAt": to_ms(alert.recovered_at),
    }


def threshold_json(t):
    return {
        "id": str(t.pk),
        "param": t.param,
        "machineId": t.machine_id or "all",
        "limit": t.limit,
    }


def phone_json(p):
    return {"id": str(p.pk), "digits": p.digits, "label": p.label}


class ThresholdSerializer(serializers.Serializer):
    param = serializers.ChoiceField(Threshold.Param.values)
    machineId = serializers.CharField(max_length=64, default="all")
    limit = serializers.FloatField()

    def validate(self, attrs):
        limit, param = attrs["limit"], attrs["param"]
        low, high, message = LIMIT_RANGES[param]
        if limit != limit or not low < limit <= high:
            raise serializers.ValidationError({"limit": message})

        machine_id = attrs["machineId"]
        attrs["machine"] = None
        if machine_id != "all":
            machine = accessible_machines(self.context["user"]).filter(pk=machine_id).first()
            if machine is None:
                raise serializers.ValidationError({"machineId": "Unknown machine."})
            attrs["machine"] = machine
        return attrs

    def check_unique(self, attrs, exclude_pk=None):
        qs = Threshold.objects.filter(owner=self.context["user"], param=attrs["param"], machine=attrs["machine"])
        if exclude_pk:
            qs = qs.exclude(pk=exclude_pk)
        if qs.exists():
            raise ApiError(
                "A threshold for that parameter and machine already exists.", 409, "duplicate"
            )


class PhoneSerializer(serializers.Serializer):
    digits = serializers.RegexField(
        r"^\d{10}$", error_messages={"invalid": "Enter exactly 10 digits, without the country code."}
    )
    label = serializers.CharField(max_length=60, required=False, allow_blank=True, default="")

    def check_unique(self, digits, exclude_pk=None):
        qs = PhoneNumber.objects.filter(owner=self.context["user"], digits=digits)
        if exclude_pk:
            qs = qs.exclude(pk=exclude_pk)
        if qs.exists():
            raise ApiError("That number is already in the list.", 409, "duplicate")


def notifications_json(n):
    return {"alertsEnabled": n.alerts_enabled, "autoReports": n.auto_reports, "reportFrequency": n.report_frequency}


class NotificationsSerializer(serializers.Serializer):
    alertsEnabled = serializers.BooleanField()
    autoReports = serializers.BooleanField()
    reportFrequency = serializers.ChoiceField(NotificationSettings.Frequency.values)

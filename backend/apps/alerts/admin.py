from django.contrib import admin

from .models import Alert, AlertEvent, Threshold


@admin.register(Threshold)
class ThresholdAdmin(admin.ModelAdmin):
    list_display = ["owner", "param", "machine", "limit"]


@admin.register(Alert)
class AlertAdmin(admin.ModelAdmin):
    list_display = ["machine", "param", "status", "reading", "since", "recovered_at"]
    list_filter = ["status"]


@admin.register(AlertEvent)
class AlertEventAdmin(admin.ModelAdmin):
    list_display = ["machine", "param", "kind", "reading", "occurred_at"]
    list_filter = ["kind", "param"]
    date_hierarchy = "occurred_at"

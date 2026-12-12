from .models import NotificationSettings, Threshold

# Alert limits every owner starts with (all machines). Owners can edit or delete them in Settings.
DEFAULT_LIMITS = (
    ("overVoltage", 250),
    ("underVoltage", 200),
    ("overCurrent", 10),
    ("motorOverload", 100),
    ("noPaddyRunning", 30),
)


def ensure_default_thresholds(owner_id):
    """Create the default limits once per owner; later deletions are respected."""
    settings, _ = NotificationSettings.objects.get_or_create(owner_id=owner_id)
    if settings.defaults_seeded:
        return
    for param, limit in DEFAULT_LIMITS:
        Threshold.objects.get_or_create(
            owner_id=owner_id, param=param, machine=None, defaults={"limit": limit}
        )
    settings.defaults_seeded = True
    settings.save(update_fields=["defaults_seeded"])

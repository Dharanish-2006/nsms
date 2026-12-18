from django.db import migrations


def lower_default_overload(apps, schema_editor):
    """The overload band starts above 95 %, so the default alert follows. Only limits still at the
    old default (100 %, all machines) are moved; anything the owner changed is left alone."""
    Threshold = apps.get_model("alerts", "Threshold")
    Threshold.objects.filter(param="motorOverload", machine__isnull=True, limit=100).update(limit=95)


class Migration(migrations.Migration):
    dependencies = [("alerts", "0008_alert_event_history")]
    operations = [migrations.RunPython(lower_default_overload, migrations.RunPython.noop)]

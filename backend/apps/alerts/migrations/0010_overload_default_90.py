from django.db import migrations


def lower_default_overload(apps, schema_editor):
    """The overload band now starts above 90 %, so the default alert follows. Only limits still at
    the previous default (95 %, all machines) are moved; anything the owner changed is left alone."""
    Threshold = apps.get_model("alerts", "Threshold")
    Threshold.objects.filter(param="motorOverload", machine__isnull=True, limit=95).update(limit=90)


class Migration(migrations.Migration):
    dependencies = [("alerts", "0009_overload_default_95")]
    operations = [migrations.RunPython(lower_default_overload, migrations.RunPython.noop)]

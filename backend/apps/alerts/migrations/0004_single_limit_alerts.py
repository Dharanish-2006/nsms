from django.db import migrations, models


def to_single_limit(apps, schema_editor):
    Threshold = apps.get_model("alerts", "Threshold")
    for t in Threshold.objects.all():
        t.limit = t.warning if t.warning is not None else (t.critical if t.critical is not None else 0.9)
        t.save(update_fields=["limit"])


class Migration(migrations.Migration):

    dependencies = [
        ("alerts", "0003_notification_last_report_key"),
    ]

    operations = [
        migrations.AddField(model_name="threshold", name="limit", field=models.FloatField(default=0.9), preserve_default=False),
        migrations.RunPython(to_single_limit, migrations.RunPython.noop),
        migrations.RemoveField(model_name="threshold", name="warning"),
        migrations.RemoveField(model_name="threshold", name="critical"),
        migrations.RemoveField(model_name="alert", name="severity"),
        migrations.RemoveField(model_name="alert", name="notified_severity"),
        migrations.AlterField(model_name="alert", name="param", field=models.CharField(max_length=24)),
    ]


from django.db import migrations, models


def lower_default_threshold(apps, schema_editor):
    apps.get_model("plants", "Machine").objects.filter(on_threshold_kw=0.5).update(on_threshold_kw=0.1)


class Migration(migrations.Migration):

    dependencies = [
        ("plants", "0003_machine_configured"),
    ]

    operations = [
        migrations.AlterField(
            model_name="machine",
            name="on_threshold_kw",
            field=models.FloatField(default=0.1),
        ),
        migrations.RunPython(lower_default_threshold, migrations.RunPython.noop),
    ]

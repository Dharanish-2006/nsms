
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("telemetry", "0001_initial"),
    ]

    operations = [
        migrations.AddField(
            model_name="machinestate",
            name="calc",
            field=models.JSONField(blank=True, default=dict),
        ),
    ]

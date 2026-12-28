
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("telemetry", "0003_dailyreport_avg_kva_dailyreport_idle_kwh_and_more"),
    ]

    operations = [
        migrations.AddField(
            model_name="hourlyreport",
            name="starts",
            field=models.PositiveIntegerField(default=0),
        ),
        migrations.AddField(
            model_name="hourlyreport",
            name="stops",
            field=models.PositiveIntegerField(default=0),
        ),
    ]

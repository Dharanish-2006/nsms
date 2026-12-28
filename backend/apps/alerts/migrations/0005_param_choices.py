
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("alerts", "0004_single_limit_alerts"),
    ]

    operations = [
        migrations.AlterField(
            model_name="threshold",
            name="param",
            field=models.CharField(
                choices=[
                    ("powerFactor", "Power Factor"),
                    ("overVoltage", "Over Voltage"),
                    ("underVoltage", "Under Voltage"),
                    ("overCurrent", "Over Current"),
                    ("motorOverload", "Motor Overload"),
                    ("noPaddyRunning", "No Paddy"),
                ],
                max_length=24,
            ),
        ),
    ]

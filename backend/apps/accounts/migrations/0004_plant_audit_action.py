
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("accounts", "0003_machine_configured"),
    ]

    operations = [
        migrations.AlterField(
            model_name="adminauditlog",
            name="action",
            field=models.CharField(
                choices=[
                    ("user_approved", "User Approved"),
                    ("user_rejected", "User Rejected"),
                    ("gateway_verified", "Gateway Verified"),
                    ("gateway_key_rotated", "Gateway Key Rotated"),
                    ("gateway_assigned", "Gateway Assigned"),
                    ("gateway_connected", "Gateway Connected"),
                    ("gateway_disconnected", "Gateway Disconnected"),
                    ("machine_configured", "Machine Configured"),
                    ("gateway_plant_set", "Gateway Plant Set"),
                ],
                max_length=30,
            ),
        ),
    ]

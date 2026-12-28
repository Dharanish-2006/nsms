
import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("accounts", "0006_authtoken_device"),
    ]

    operations = [
        migrations.AddField(
            model_name="user",
            name="parent",
            field=models.ForeignKey(
                blank=True,
                null=True,
                on_delete=django.db.models.deletion.CASCADE,
                related_name="sub_accounts",
                to=settings.AUTH_USER_MODEL,
            ),
        ),
        migrations.AddField(
            model_name="user",
            name="sub_account_limit",
            field=models.PositiveSmallIntegerField(default=0),
        ),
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
                    ("sub_account_created", "Sub Account Created"),
                    ("sub_account_updated", "Sub Account Updated"),
                    ("sub_account_removed", "Sub Account Removed"),
                    ("sub_account_limit_set", "Sub Account Limit Set"),
                ],
                max_length=30,
            ),
        ),
    ]

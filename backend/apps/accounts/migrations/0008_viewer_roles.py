
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("accounts", "0007_sub_accounts"),
    ]

    operations = [
        migrations.AddField(
            model_name="user",
            name="district",
            field=models.CharField(blank=True, default="", max_length=60),
        ),
        migrations.AddField(
            model_name="user",
            name="state",
            field=models.CharField(blank=True, default="", max_length=60),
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
                    ("viewer_created", "Viewer Created"),
                    ("viewer_updated", "Viewer Updated"),
                    ("viewer_removed", "Viewer Removed"),
                    ("plant_location_set", "Plant Location Set"),
                ],
                max_length=30,
            ),
        ),
        migrations.AlterField(
            model_name="user",
            name="requested_role",
            field=models.CharField(
                choices=[
                    ("admin", "Admin"),
                    ("user", "User"),
                    ("district_owner", "District Owner"),
                    ("state_owner", "State Owner"),
                ],
                default="user",
                max_length=20,
            ),
        ),
        migrations.AlterField(
            model_name="user",
            name="role",
            field=models.CharField(
                choices=[
                    ("admin", "Admin"),
                    ("user", "User"),
                    ("district_owner", "District Owner"),
                    ("state_owner", "State Owner"),
                ],
                default="user",
                max_length=20,
            ),
        ),
    ]

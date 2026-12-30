import django.db.models.deletion
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("plants", "0005_viewer_roles"),
        ("telemetry", "0004_hourlyreport_starts_stops"),
    ]

    operations = [
        migrations.CreateModel(
            name="RawPayload",
            fields=[
                (
                    "id",
                    models.BigAutoField(
                        auto_created=True,
                        primary_key=True,
                        serialize=False,
                        verbose_name="ID",
                    ),
                ),
                ("received_at", models.DateTimeField(auto_now_add=True)),
                ("source", models.CharField(max_length=8)),
                ("payload", models.JSONField(default=dict)),
                ("accepted", models.PositiveIntegerField(default=0)),
                ("rejected", models.PositiveIntegerField(default=0)),
                (
                    "gateway",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name="raw_payloads",
                        to="plants.gateway",
                    ),
                ),
            ],
            options={
                "indexes": [
                    models.Index(
                        fields=["gateway", "-id"], name="telemetry_r_gateway_3aba64_idx"
                    )
                ],
            },
        ),
    ]

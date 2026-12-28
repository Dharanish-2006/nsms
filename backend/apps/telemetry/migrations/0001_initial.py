
import django.db.models.deletion
from django.db import migrations, models


class Migration(migrations.Migration):

    initial = True

    dependencies = [
        ("plants", "0001_initial"),
    ]

    operations = [
        migrations.CreateModel(
            name="MachineState",
            fields=[
                (
                    "machine",
                    models.OneToOneField(
                        on_delete=django.db.models.deletion.CASCADE,
                        primary_key=True,
                        related_name="state",
                        serialize=False,
                        to="plants.machine",
                    ),
                ),
                ("last_ts", models.DateTimeField(blank=True, null=True)),
                ("last_raw_ts", models.DateTimeField(blank=True, null=True)),
                ("received_at", models.DateTimeField(blank=True, null=True)),
                ("on", models.BooleanField(default=False)),
                ("kw", models.FloatField(default=0)),
                ("pf", models.FloatField(blank=True, null=True)),
                ("kva", models.FloatField(default=0)),
                ("kvar", models.FloatField(default=0)),
                ("current", models.FloatField(default=0)),
                ("voltage", models.FloatField(blank=True, null=True)),
                ("frequency", models.FloatField(blank=True, null=True)),
                ("total_kwh", models.FloatField(blank=True, null=True)),
                ("total_kvarh", models.FloatField(blank=True, null=True)),
                ("total_kvah", models.FloatField(blank=True, null=True)),
                ("run_start", models.DateTimeField(blank=True, null=True)),
                ("last_stop", models.DateTimeField(blank=True, null=True)),
                ("run_sec", models.FloatField(default=0)),
                ("run_kwh", models.FloatField(default=0)),
                ("run_pf_sum", models.FloatField(default=0)),
                ("run_pf_n", models.PositiveIntegerField(default=0)),
                ("today_date", models.DateField(blank=True, null=True)),
                ("today_sec", models.FloatField(default=0)),
                ("total_runtime_sec", models.FloatField(default=0)),
            ],
        ),
        migrations.CreateModel(
            name="DailyReport",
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
                ("date", models.DateField()),
                ("kwh", models.FloatField(default=0)),
                ("run_kwh", models.FloatField(default=0)),
                ("kvarh", models.FloatField(default=0)),
                ("kvah", models.FloatField(default=0)),
                ("run_seconds", models.FloatField(default=0)),
                ("avg_kw", models.FloatField(default=0)),
                ("max_kw", models.FloatField(default=0)),
                ("avg_pf", models.FloatField(blank=True, null=True)),
                ("max_current", models.FloatField(default=0)),
                ("samples", models.PositiveIntegerField(default=0)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                (
                    "machine",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name="daily_reports",
                        to="plants.machine",
                    ),
                ),
            ],
            options={
                "indexes": [
                    models.Index(fields=["date"], name="telemetry_d_date_f31939_idx")
                ],
                "constraints": [
                    models.UniqueConstraint(
                        fields=("machine", "date"), name="unique_daily_report"
                    )
                ],
            },
        ),
        migrations.CreateModel(
            name="HourlyReport",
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
                ("hour", models.DateTimeField()),
                ("kwh", models.FloatField(default=0)),
                ("run_kwh", models.FloatField(default=0)),
                ("kvarh", models.FloatField(default=0)),
                ("kvah", models.FloatField(default=0)),
                ("run_seconds", models.FloatField(default=0)),
                ("samples", models.PositiveIntegerField(default=0)),
                ("sum_kw", models.FloatField(default=0)),
                ("max_kw", models.FloatField(default=0)),
                ("sum_current", models.FloatField(default=0)),
                ("max_current", models.FloatField(default=0)),
                ("pf_samples", models.PositiveIntegerField(default=0)),
                ("sum_pf", models.FloatField(default=0)),
                (
                    "machine",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name="hourly_reports",
                        to="plants.machine",
                    ),
                ),
            ],
            options={
                "indexes": [
                    models.Index(fields=["hour"], name="telemetry_h_hour_658d60_idx")
                ],
                "constraints": [
                    models.UniqueConstraint(
                        fields=("machine", "hour"), name="unique_hourly_report"
                    )
                ],
            },
        ),
        migrations.CreateModel(
            name="Reading",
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
                ("ts", models.DateTimeField()),
                ("on", models.BooleanField(default=False)),
                ("kw", models.FloatField()),
                ("pf", models.FloatField(blank=True, null=True)),
                ("kva", models.FloatField(default=0)),
                ("kvar", models.FloatField(default=0)),
                ("current", models.FloatField(default=0)),
                ("voltage", models.FloatField(blank=True, null=True)),
                ("frequency", models.FloatField(blank=True, null=True)),
                (
                    "machine",
                    models.ForeignKey(
                        on_delete=django.db.models.deletion.CASCADE,
                        related_name="readings",
                        to="plants.machine",
                    ),
                ),
            ],
            options={
                "indexes": [
                    models.Index(fields=["ts"], name="telemetry_r_ts_29fc0d_idx")
                ],
                "constraints": [
                    models.UniqueConstraint(
                        fields=("machine", "ts"), name="unique_reading_per_machine_ts"
                    )
                ],
            },
        ),
    ]

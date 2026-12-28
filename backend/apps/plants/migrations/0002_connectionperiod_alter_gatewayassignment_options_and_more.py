
import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


def keep_existing_access(apps, schema_editor):
    from django.utils import timezone

    Assignment = apps.get_model("plants", "GatewayAssignment")
    Period = apps.get_model("plants", "ConnectionPeriod")
    seen = set()
    for a in Assignment.objects.order_by("assigned_at", "pk"):
        if a.gateway_id in seen:
            a.status, a.disconnected_at = "disconnected", timezone.now()
        else:
            seen.add(a.gateway_id)
            a.status, a.connected_at = "connected", a.assigned_at
            Period.objects.create(assignment=a, start=a.assigned_at)
        a.save()


class Migration(migrations.Migration):

    dependencies = [
        ("plants", "0001_initial"),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.CreateModel(
            name="ConnectionPeriod",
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
                ("start", models.DateTimeField()),
                ("end", models.DateTimeField(blank=True, null=True)),
            ],
            options={
                "ordering": ["start"],
            },
        ),
        migrations.AlterModelOptions(
            name="gatewayassignment",
            options={"ordering": ["-assigned_at", "-pk"]},
        ),
        migrations.RemoveConstraint(
            model_name="gatewayassignment",
            name="unique_gateway_user",
        ),
        migrations.RemoveField(
            model_name="gateway",
            name="users",
        ),
        migrations.AddField(
            model_name="gateway",
            name="serial_number",
            field=models.CharField(blank=True, max_length=64, null=True, unique=True),
        ),
        migrations.AddField(
            model_name="gateway",
            name="verified",
            field=models.BooleanField(default=True),
        ),
        migrations.AddField(
            model_name="gatewayassignment",
            name="connected_at",
            field=models.DateTimeField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name="gatewayassignment",
            name="connected_by",
            field=models.ForeignKey(
                blank=True,
                null=True,
                on_delete=django.db.models.deletion.SET_NULL,
                related_name="+",
                to=settings.AUTH_USER_MODEL,
            ),
        ),
        migrations.AddField(
            model_name="gatewayassignment",
            name="disconnected_at",
            field=models.DateTimeField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name="gatewayassignment",
            name="disconnected_by",
            field=models.ForeignKey(
                blank=True,
                null=True,
                on_delete=django.db.models.deletion.SET_NULL,
                related_name="+",
                to=settings.AUTH_USER_MODEL,
            ),
        ),
        migrations.AddField(
            model_name="gatewayassignment",
            name="status",
            field=models.CharField(
                choices=[
                    ("assigned", "Assigned"),
                    ("connected", "Connected"),
                    ("disconnected", "Disconnected"),
                ],
                default="assigned",
                max_length=12,
            ),
        ),
        migrations.AddField(
            model_name="connectionperiod",
            name="assignment",
            field=models.ForeignKey(
                on_delete=django.db.models.deletion.CASCADE,
                related_name="periods",
                to="plants.gatewayassignment",
            ),
        ),
        migrations.RunPython(keep_existing_access, migrations.RunPython.noop),
        migrations.AddConstraint(
            model_name="gatewayassignment",
            constraint=models.UniqueConstraint(
                condition=models.Q(("status__in", ["assigned", "connected"])),
                fields=("gateway",),
                name="one_live_assignment_per_gateway",
            ),
        ),
    ]

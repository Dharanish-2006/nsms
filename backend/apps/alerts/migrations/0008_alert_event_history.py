
import django.db.models.deletion
import django.utils.timezone
from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('alerts', '0007_push_devices'),
        ('plants', '0004_smart_milling_calcs'),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.CreateModel(
            name='AlertEvent',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('param', models.CharField(max_length=24)),
                ('kind', models.CharField(choices=[('raised', 'Raised'), ('escalated', 'Escalated'), ('deescalated', 'Deescalated'), ('recovered', 'Recovered')], max_length=12)),
                ('reading', models.FloatField()),
                ('limit_value', models.FloatField()),
                ('occurred_at', models.DateTimeField(db_index=True, default=django.utils.timezone.now)),
                ('machine', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='alert_events', to='plants.machine')),
                ('owner', models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='alert_events', to=settings.AUTH_USER_MODEL)),
                ('threshold', models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.SET_NULL, related_name='events', to='alerts.threshold')),
            ],
            options={
                'indexes': [models.Index(fields=['owner', 'machine', 'occurred_at'], name='alerts_aler_owner_i_c0ce43_idx'), models.Index(fields=['machine', 'param', 'occurred_at'], name='alerts_aler_machine_132447_idx')],
            },
        ),
    ]

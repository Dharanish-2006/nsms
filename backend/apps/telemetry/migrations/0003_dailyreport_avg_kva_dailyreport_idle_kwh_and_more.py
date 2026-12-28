
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('telemetry', '0002_smart_milling_calcs'),
    ]

    operations = [
        migrations.AddField(
            model_name='dailyreport',
            name='avg_kva',
            field=models.FloatField(default=0),
        ),
        migrations.AddField(
            model_name='dailyreport',
            name='idle_kwh',
            field=models.FloatField(default=0),
        ),
        migrations.AddField(
            model_name='dailyreport',
            name='idle_seconds',
            field=models.FloatField(default=0),
        ),
        migrations.AddField(
            model_name='dailyreport',
            name='max_demand_kva',
            field=models.FloatField(default=0),
        ),
        migrations.AddField(
            model_name='dailyreport',
            name='max_kva',
            field=models.FloatField(default=0),
        ),
        migrations.AddField(
            model_name='dailyreport',
            name='optimal_seconds',
            field=models.FloatField(default=0),
        ),
        migrations.AddField(
            model_name='dailyreport',
            name='overload_seconds',
            field=models.FloatField(default=0),
        ),
        migrations.AddField(
            model_name='dailyreport',
            name='underload_seconds',
            field=models.FloatField(default=0),
        ),
        migrations.AddField(
            model_name='hourlyreport',
            name='idle_kwh',
            field=models.FloatField(default=0),
        ),
        migrations.AddField(
            model_name='hourlyreport',
            name='idle_seconds',
            field=models.FloatField(default=0),
        ),
        migrations.AddField(
            model_name='hourlyreport',
            name='max_demand_kva',
            field=models.FloatField(default=0),
        ),
        migrations.AddField(
            model_name='hourlyreport',
            name='max_kva',
            field=models.FloatField(default=0),
        ),
        migrations.AddField(
            model_name='hourlyreport',
            name='optimal_seconds',
            field=models.FloatField(default=0),
        ),
        migrations.AddField(
            model_name='hourlyreport',
            name='overload_seconds',
            field=models.FloatField(default=0),
        ),
        migrations.AddField(
            model_name='hourlyreport',
            name='sum_kva',
            field=models.FloatField(default=0),
        ),
        migrations.AddField(
            model_name='hourlyreport',
            name='underload_seconds',
            field=models.FloatField(default=0),
        ),
    ]

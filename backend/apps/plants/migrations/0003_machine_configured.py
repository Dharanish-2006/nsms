
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("plants", "0002_connectionperiod_alter_gatewayassignment_options_and_more"),
    ]

    operations = [
        migrations.AddField(
            model_name="machine",
            name="configured",
            field=models.BooleanField(default=True),
        ),
    ]

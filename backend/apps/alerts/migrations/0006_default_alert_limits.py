
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("alerts", "0005_param_choices"),
    ]

    operations = [
        migrations.AddField(
            model_name="notificationsettings",
            name="defaults_seeded",
            field=models.BooleanField(default=False),
        ),
    ]

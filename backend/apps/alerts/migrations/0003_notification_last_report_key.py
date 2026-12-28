
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("alerts", "0002_notificationsettings_phonenumber_owner_and_more"),
    ]

    operations = [
        migrations.AddField(
            model_name="notificationsettings",
            name="last_report_key",
            field=models.CharField(blank=True, max_length=20),
        ),
    ]

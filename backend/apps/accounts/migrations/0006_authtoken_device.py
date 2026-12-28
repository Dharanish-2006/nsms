
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("accounts", "0005_remove_phone_and_mobile"),
    ]

    operations = [
        migrations.AddField(
            model_name="authtoken",
            name="device",
            field=models.CharField(blank=True, default="", max_length=80),
        ),
    ]

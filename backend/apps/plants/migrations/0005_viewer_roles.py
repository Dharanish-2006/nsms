
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("plants", "0004_smart_milling_calcs"),
    ]

    operations = [
        migrations.AddField(
            model_name="plant",
            name="district",
            field=models.CharField(
                blank=True, db_index=True, default="", max_length=60
            ),
        ),
        migrations.AddField(
            model_name="plant",
            name="state",
            field=models.CharField(
                blank=True, db_index=True, default="", max_length=60
            ),
        ),
    ]


from django.db import migrations


class Migration(migrations.Migration):

    dependencies = [
        ("accounts", "0004_plant_audit_action"),
    ]

    operations = [
        migrations.RemoveField(
            model_name="user",
            name="mobile",
        ),
    ]


from django.db import migrations


class Migration(migrations.Migration):

    dependencies = [
        ("alerts", "0010_overload_default_90"),
    ]

    operations = [
        migrations.DeleteModel(
            name="PhoneNumber",
        ),
    ]

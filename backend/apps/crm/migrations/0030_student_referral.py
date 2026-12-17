from django.db import migrations, models
import apps.core.models


class Migration(migrations.Migration):
    dependencies = [("crm", "0029_merge_agreed_into_to_pay")]

    operations = [
        migrations.CreateModel(
            name="StudentReferral",
            fields=[
                ("id", models.CharField(default=apps.core.models.new_id, editable=False, max_length=64, primary_key=True, serialize=False)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
                ("referrer_name", models.CharField(max_length=200)),
                ("referrer_email", models.EmailField(max_length=254)),
                ("referrer_phone", models.CharField(max_length=32)),
                ("student_name", models.CharField(max_length=200)),
                ("student_phone", models.CharField(max_length=32)),
                ("student_email", models.EmailField(max_length=254)),
                ("status", models.CharField(db_index=True, default="new", max_length=30)),
                ("source", models.CharField(default="homepage_referral", max_length=100)),
            ],
            options={"ordering": ["-created_at"]},
        ),
    ]

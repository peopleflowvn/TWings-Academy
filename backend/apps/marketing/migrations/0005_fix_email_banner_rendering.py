from django.db import migrations


def fix_email_banner_rendering(apps, schema_editor):
    from apps.marketing.templates_library import STARTER_CAMPAIGN, STARTER_TEMPLATES

    MarketingTemplate = apps.get_model("marketing", "MarketingTemplate")
    EmailCampaign = apps.get_model("marketing", "EmailCampaign")

    for tpl in STARTER_TEMPLATES:
        MarketingTemplate.objects.update_or_create(
            slug=tpl["slug"],
            defaults={
                "name": tpl["name"],
                "category": tpl["category"],
                "description": tpl["description"],
                "subject": tpl["subject"],
                "preview_text": tpl["preview_text"],
                "html_body": tpl["html_body"],
                "brand": tpl["brand"],
                "is_builtin": True,
            },
        )

    EmailCampaign.objects.filter(slug=STARTER_CAMPAIGN["slug"], status="draft").update(
        subject=STARTER_CAMPAIGN["subject"],
        preview_text=STARTER_CAMPAIGN["preview_text"],
        html_body=STARTER_CAMPAIGN["html_body"],
    )


class Migration(migrations.Migration):
    dependencies = [
        ("marketing", "0004_upgrade_responsive_antispam_templates"),
    ]

    operations = [
        migrations.RunPython(fix_email_banner_rendering, migrations.RunPython.noop),
    ]


from django.db import migrations


def seed_marketing_templates(apps, schema_editor):
    from apps.marketing.templates_library import STARTER_CAMPAIGN, STARTER_TEMPLATES

    MarketingTemplate = apps.get_model("marketing", "MarketingTemplate")
    EmailCampaign = apps.get_model("marketing", "EmailCampaign")

    templates_by_slug = {}
    for tpl in STARTER_TEMPLATES:
        obj, _ = MarketingTemplate.objects.get_or_create(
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
        templates_by_slug[tpl["slug"]] = obj

    EmailCampaign.objects.get_or_create(
        slug=STARTER_CAMPAIGN["slug"],
        defaults={
            "name": STARTER_CAMPAIGN["name"],
            "template": templates_by_slug.get(STARTER_CAMPAIGN["template_slug"]),
            "subject": STARTER_CAMPAIGN["subject"],
            "preview_text": STARTER_CAMPAIGN["preview_text"],
            "html_body": STARTER_CAMPAIGN["html_body"],
            "brand": STARTER_CAMPAIGN["brand"],
            "status": "draft",
        },
    )


class Migration(migrations.Migration):
    dependencies = [
        ("marketing", "0002_marketingtemplate_emailcampaign_template"),
    ]

    operations = [
        migrations.RunPython(seed_marketing_templates, migrations.RunPython.noop),
    ]


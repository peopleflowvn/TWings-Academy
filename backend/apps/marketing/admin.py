from django.contrib import admin

from .models import (
    AudienceList,
    CampaignClick,
    CampaignRecipient,
    ContactImportBatch,
    ContactTag,
    EmailCampaign,
    MarketingContact,
    MarketingTemplate,
)


@admin.register(MarketingTemplate)
class MarketingTemplateAdmin(admin.ModelAdmin):
    list_display = ("name", "slug", "category", "is_builtin", "updated_at")
    list_filter = ("category", "is_builtin")
    search_fields = ("name", "subject")


@admin.register(AudienceList)
class AudienceListAdmin(admin.ModelAdmin):
    list_display = ("name", "slug", "source", "created_at")
    search_fields = ("name", "slug", "source")


@admin.register(ContactTag)
class ContactTagAdmin(admin.ModelAdmin):
    list_display = ("name", "slug", "color")
    search_fields = ("name", "slug")


@admin.register(MarketingContact)
class MarketingContactAdmin(admin.ModelAdmin):
    list_display = ("email", "full_name", "phone", "status", "engagement_score", "created_at")
    list_filter = ("status", "area")
    search_fields = ("email", "full_name", "phone", "university", "organization")


@admin.register(ContactImportBatch)
class ContactImportBatchAdmin(admin.ModelAdmin):
    list_display = ("file_name", "target_list", "total_rows", "created_count", "updated_count", "created_at")


@admin.register(EmailCampaign)
class EmailCampaignAdmin(admin.ModelAdmin):
    list_display = ("name", "status", "total_recipients", "sent_count", "click_count", "created_at")
    list_filter = ("status", "brand")
    search_fields = ("name", "subject")


@admin.register(CampaignRecipient)
class CampaignRecipientAdmin(admin.ModelAdmin):
    list_display = ("campaign", "email", "status", "click_count", "sent_at")
    list_filter = ("status",)
    search_fields = ("email", "full_name")


@admin.register(CampaignClick)
class CampaignClickAdmin(admin.ModelAdmin):
    list_display = ("campaign", "recipient", "url", "clicked_at")

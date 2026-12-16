from rest_framework import serializers

from apps.catalog.models import Course

from .campaigns import resolve_audience
from .models import (
    AudienceList,
    CampaignRecipient,
    ContactImportBatch,
    ContactTag,
    EmailCampaign,
    MarketingContact,
    MarketingTemplate,
)


class AudienceListSerializer(serializers.ModelSerializer):
    contact_count = serializers.IntegerField(read_only=True, default=0)
    subscribed_count = serializers.IntegerField(read_only=True, default=0)

    class Meta:
        model = AudienceList
        fields = [
            "id",
            "name",
            "slug",
            "description",
            "source",
            "contact_count",
            "subscribed_count",
            "created_at",
            "updated_at",
        ]
        read_only_fields = ["slug", "created_at", "updated_at"]


class ContactTagSerializer(serializers.ModelSerializer):
    contact_count = serializers.IntegerField(read_only=True, default=0)

    class Meta:
        model = ContactTag
        fields = ["id", "name", "slug", "color", "contact_count", "created_at"]
        read_only_fields = ["slug", "created_at"]


class MarketingContactSerializer(serializers.ModelSerializer):
    lists = AudienceListSerializer(many=True, read_only=True)
    tags = ContactTagSerializer(many=True, read_only=True)
    list_ids = serializers.PrimaryKeyRelatedField(
        source="lists", queryset=AudienceList.objects.all(), many=True, write_only=True, required=False
    )
    tag_ids = serializers.PrimaryKeyRelatedField(
        source="tags", queryset=ContactTag.objects.all(), many=True, write_only=True, required=False
    )
    interested_course_ids = serializers.PrimaryKeyRelatedField(
        source="interested_courses", queryset=Course.objects.all(), many=True, required=False
    )
    learner_code = serializers.CharField(source="learner.code", read_only=True, default="")

    class Meta:
        model = MarketingContact
        fields = [
            "id",
            "email",
            "full_name",
            "phone",
            "area",
            "university",
            "major",
            "graduation_year",
            "organization",
            "job_title",
            "source",
            "consent_note",
            "note",
            "status",
            "unsubscribed_at",
            "unsubscribe_reason",
            "learner",
            "learner_code",
            "lists",
            "tags",
            "list_ids",
            "tag_ids",
            "interested_course_ids",
            "last_sent_at",
            "last_opened_at",
            "last_clicked_at",
            "open_count",
            "click_count",
            "engagement_score",
            "created_at",
            "updated_at",
        ]
        read_only_fields = [
            "unsubscribed_at",
            "last_sent_at",
            "last_opened_at",
            "last_clicked_at",
            "open_count",
            "click_count",
            "engagement_score",
            "created_at",
            "updated_at",
        ]


class ContactImportBatchSerializer(serializers.ModelSerializer):
    target_list_name = serializers.CharField(source="target_list.name", read_only=True, default="")
    uploaded_by_name = serializers.SerializerMethodField()

    class Meta:
        model = ContactImportBatch
        fields = [
            "id",
            "file_name",
            "target_list",
            "target_list_name",
            "default_tag_names",
            "total_rows",
            "created_count",
            "updated_count",
            "skipped_count",
            "invalid_count",
            "error_samples",
            "uploaded_by_name",
            "created_at",
        ]

    def get_uploaded_by_name(self, obj):
        if not obj.uploaded_by:
            return ""
        return obj.uploaded_by.name or obj.uploaded_by.email


class MarketingTemplateSerializer(serializers.ModelSerializer):
    class Meta:
        model = MarketingTemplate
        fields = [
            "id",
            "name",
            "slug",
            "category",
            "description",
            "subject",
            "preview_text",
            "html_body",
            "brand",
            "is_builtin",
            "created_at",
            "updated_at",
        ]
        read_only_fields = ["slug", "is_builtin", "created_at", "updated_at"]


class EmailCampaignSerializer(serializers.ModelSerializer):
    target_list_ids = serializers.PrimaryKeyRelatedField(
        source="target_lists", queryset=AudienceList.objects.all(), many=True, required=False
    )
    target_tag_ids = serializers.PrimaryKeyRelatedField(
        source="target_tags", queryset=ContactTag.objects.all(), many=True, required=False
    )
    exclude_list_ids = serializers.PrimaryKeyRelatedField(
        source="exclude_lists", queryset=AudienceList.objects.all(), many=True, required=False
    )
    exclude_tag_ids = serializers.PrimaryKeyRelatedField(
        source="exclude_tags", queryset=ContactTag.objects.all(), many=True, required=False
    )
    featured_course_ids = serializers.PrimaryKeyRelatedField(
        source="featured_courses", queryset=Course.objects.all(), many=True, required=False
    )
    estimated_recipients = serializers.SerializerMethodField()

    class Meta:
        model = EmailCampaign
        fields = [
            "id",
            "name",
            "slug",
            "template",
            "subject",
            "preview_text",
            "html_body",
            "brand",
            "featured_course_ids",
            "target_list_ids",
            "target_tag_ids",
            "exclude_list_ids",
            "exclude_tag_ids",
            "exclude_enrolled_featured",
            "status",
            "scheduled_at",
            "started_at",
            "completed_at",
            "throttle_seconds",
            "total_recipients",
            "sent_count",
            "failed_count",
            "skipped_count",
            "open_count",
            "click_count",
            "unsubscribe_count",
            "estimated_recipients",
            "created_at",
            "updated_at",
        ]
        read_only_fields = [
            "slug",
            "status",
            "started_at",
            "completed_at",
            "total_recipients",
            "sent_count",
            "failed_count",
            "skipped_count",
            "open_count",
            "click_count",
            "unsubscribe_count",
            "created_at",
            "updated_at",
        ]

    def get_estimated_recipients(self, obj):
        if obj.status in ("draft", "scheduled"):
            return resolve_audience(obj).count()
        return obj.total_recipients


class CampaignRecipientSerializer(serializers.ModelSerializer):
    class Meta:
        model = CampaignRecipient
        fields = [
            "id",
            "contact",
            "email",
            "full_name",
            "status",
            "error_message",
            "sent_at",
            "opened_at",
            "clicked_at",
            "click_count",
            "unsubscribed_at",
        ]

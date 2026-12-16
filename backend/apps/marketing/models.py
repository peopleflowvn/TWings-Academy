import secrets

from django.conf import settings
from django.db import models
from django.utils.text import slugify

from apps.catalog.models import Course
from apps.core.models import BaseModel
from apps.crm.models import Learner
from apps.notifications.models import EmailLog


def new_recipient_token() -> str:
    return secrets.token_urlsafe(24)[:32]


def _unique_slug(model_cls, base_text: str, current_pk=None) -> str:
    base = slugify(base_text or "")[:64] or secrets.token_hex(4)
    candidate = base
    idx = 2
    qs = model_cls.objects.all()
    if current_pk:
        qs = qs.exclude(pk=current_pk)
    while qs.filter(slug=candidate).exists():
        suffix = f"-{idx}"
        candidate = f"{base[: 64 - len(suffix)]}{suffix}"
        idx += 1
    return candidate


class AudienceList(BaseModel):
    """A named bucket of potential contacts (e.g. 'SV ĐH Kinh tế 2026', 'Hội thảo Banking')."""

    name = models.CharField(max_length=160)
    slug = models.SlugField(max_length=80, unique=True, blank=True)
    description = models.CharField(max_length=500, blank=True)
    source = models.CharField(max_length=120, blank=True)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL)

    class Meta:
        ordering = ["-created_at"]

    def save(self, *args, **kwargs):
        if not self.slug:
            self.slug = _unique_slug(AudienceList, self.name, self.pk)
        super().save(*args, **kwargs)

    def __str__(self):
        return self.name


class ContactTag(BaseModel):
    """Flexible label for segmenting contacts (e.g. 'quan-tam-rb', 'ha-noi', 'hot-click')."""

    name = models.CharField(max_length=80)
    slug = models.SlugField(max_length=80, unique=True, blank=True)
    color = models.CharField(max_length=20, default="#2563EB")

    class Meta:
        ordering = ["name"]

    def save(self, *args, **kwargs):
        if not self.slug:
            self.slug = _unique_slug(ContactTag, self.name, self.pk)
        super().save(*args, **kwargs)

    def __str__(self):
        return self.name


class MarketingContact(BaseModel):
    """
    CRM Prospect Pool (Layer 1): cold/warm contacts imported from Excel/CSV or synced from Learners.
    Kept separate from active Sales Orders so bulk imports never flood the sales kanban or SLA alerts.
    """

    STATUS_CHOICES = [
        ("subscribed", "Đang nhận tin"),
        ("unsubscribed", "Đã hủy đăng ký"),
        ("bounced", "Email lỗi (Bounce)"),
        ("complained", "Báo spam"),
    ]

    email = models.EmailField()
    email_index = models.CharField(max_length=254, unique=True, db_index=True, editable=False)
    full_name = models.CharField(max_length=200, blank=True)
    phone = models.CharField(max_length=32, blank=True)
    phone_index = models.CharField(max_length=20, blank=True, db_index=True, editable=False)
    area = models.CharField(max_length=100, blank=True)
    university = models.CharField(max_length=200, blank=True)
    major = models.CharField(max_length=200, blank=True)
    graduation_year = models.CharField(max_length=10, blank=True)
    organization = models.CharField(max_length=200, blank=True)
    job_title = models.CharField(max_length=160, blank=True)
    source = models.CharField(max_length=160, blank=True)
    consent_note = models.CharField(max_length=300, blank=True)
    note = models.TextField(blank=True)

    interested_courses = models.ManyToManyField(Course, blank=True, related_name="interested_contacts")
    lists = models.ManyToManyField(AudienceList, blank=True, related_name="contacts")
    tags = models.ManyToManyField(ContactTag, blank=True, related_name="contacts")
    learner = models.ForeignKey(
        Learner, null=True, blank=True, on_delete=models.SET_NULL, related_name="marketing_contacts"
    )

    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default="subscribed", db_index=True)
    unsubscribed_at = models.DateTimeField(null=True, blank=True)
    unsubscribe_reason = models.CharField(max_length=300, blank=True)

    last_sent_at = models.DateTimeField(null=True, blank=True)
    last_opened_at = models.DateTimeField(null=True, blank=True)
    last_clicked_at = models.DateTimeField(null=True, blank=True)
    open_count = models.PositiveIntegerField(default=0)
    click_count = models.PositiveIntegerField(default=0)
    engagement_score = models.PositiveIntegerField(default=0, db_index=True)

    extra_fields = models.JSONField(default=dict, blank=True)

    class Meta:
        ordering = ["-created_at"]

    def save(self, *args, **kwargs):
        from apps.crm.learners import phone_key
        from apps.crm.matching import email_key

        self.email = (self.email or "").strip().lower()
        self.email_index = email_key(self.email)
        self.phone_index = phone_key(self.phone)
        if "update_fields" in kwargs and kwargs["update_fields"] is not None:
            kwargs["update_fields"] = {*kwargs["update_fields"], "email_index", "phone_index"}
        super().save(*args, **kwargs)

    def __str__(self):
        return f"{self.full_name} <{self.email}>" if self.full_name else self.email


class ContactImportBatch(BaseModel):
    """Audit record of each Excel/CSV import into the prospect pool."""

    file_name = models.CharField(max_length=255)
    uploaded_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL
    )
    target_list = models.ForeignKey(
        AudienceList, null=True, blank=True, on_delete=models.SET_NULL, related_name="import_batches"
    )
    default_tag_names = models.JSONField(default=list, blank=True)
    total_rows = models.PositiveIntegerField(default=0)
    created_count = models.PositiveIntegerField(default=0)
    updated_count = models.PositiveIntegerField(default=0)
    skipped_count = models.PositiveIntegerField(default=0)
    invalid_count = models.PositiveIntegerField(default=0)
    error_samples = models.JSONField(default=list, blank=True)

    class Meta:
        ordering = ["-created_at"]


class MarketingTemplate(BaseModel):
    """Reusable Mailchimp-style email marketing template that staff can edit and clone into campaigns."""

    CATEGORY_CHOICES = [
        ("admission", "Tuyển sinh & Khai giảng"),
        ("promo", "Ưu đãi & Giới thiệu khóa học"),
        ("event", "Hội thảo & Workshop"),
        ("referral", "Giới thiệu học viên / Cộng tác viên"),
        ("custom", "Mẫu tự tạo"),
    ]
    BRAND_CHOICES = [
        ("twings", "TWings Academy (B2C)"),
        ("corporate", "TNTalent (B2B)"),
    ]

    name = models.CharField(max_length=200)
    slug = models.SlugField(max_length=80, unique=True, blank=True)
    category = models.CharField(max_length=20, choices=CATEGORY_CHOICES, default="admission")
    description = models.CharField(max_length=400, blank=True)
    subject = models.CharField(max_length=300)
    preview_text = models.CharField(max_length=200, blank=True)
    html_body = models.TextField(blank=True)
    brand = models.CharField(max_length=20, choices=BRAND_CHOICES, default="twings")
    is_builtin = models.BooleanField(default=False)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL)

    class Meta:
        ordering = ["-is_builtin", "-updated_at"]

    def save(self, *args, **kwargs):
        if not self.slug:
            self.slug = _unique_slug(MarketingTemplate, self.name, self.pk)
        super().save(*args, **kwargs)

    def __str__(self):
        return self.name


class EmailCampaign(BaseModel):
    """A promotional email broadcast to selected AudienceLists / ContactTags."""

    STATUS_CHOICES = [
        ("draft", "Bản nháp"),
        ("scheduled", "Đã lên lịch"),
        ("sending", "Đang gửi"),
        ("paused", "Tạm dừng"),
        ("sent", "Đã gửi xong"),
        ("cancelled", "Đã hủy"),
    ]
    BRAND_CHOICES = [
        ("twings", "TWings Academy (B2C)"),
        ("corporate", "TNTalent (B2B)"),
    ]

    name = models.CharField(max_length=200)
    slug = models.SlugField(max_length=80, unique=True, blank=True)
    template = models.ForeignKey(
        MarketingTemplate, null=True, blank=True, on_delete=models.SET_NULL, related_name="campaigns"
    )
    subject = models.CharField(max_length=300)
    preview_text = models.CharField(max_length=200, blank=True)
    html_body = models.TextField(blank=True)
    brand = models.CharField(max_length=20, choices=BRAND_CHOICES, default="twings")

    featured_courses = models.ManyToManyField(Course, blank=True, related_name="email_campaigns")
    target_lists = models.ManyToManyField(AudienceList, blank=True, related_name="campaigns")
    target_tags = models.ManyToManyField(ContactTag, blank=True, related_name="campaigns")
    exclude_lists = models.ManyToManyField(AudienceList, blank=True, related_name="excluded_campaigns")
    exclude_tags = models.ManyToManyField(ContactTag, blank=True, related_name="excluded_campaigns")
    exclude_enrolled_featured = models.BooleanField(default=True)

    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default="draft", db_index=True)
    scheduled_at = models.DateTimeField(null=True, blank=True)
    started_at = models.DateTimeField(null=True, blank=True)
    completed_at = models.DateTimeField(null=True, blank=True)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="created_campaigns",
    )
    sent_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="sent_campaigns",
    )
    # Delay between consecutive messages (seconds); automatically raised for SMTP Exchange.
    throttle_seconds = models.FloatField(default=0.0)

    total_recipients = models.PositiveIntegerField(default=0)
    sent_count = models.PositiveIntegerField(default=0)
    failed_count = models.PositiveIntegerField(default=0)
    skipped_count = models.PositiveIntegerField(default=0)
    open_count = models.PositiveIntegerField(default=0)
    click_count = models.PositiveIntegerField(default=0)
    unsubscribe_count = models.PositiveIntegerField(default=0)

    class Meta:
        ordering = ["-created_at"]

    def save(self, *args, **kwargs):
        if not self.slug:
            self.slug = _unique_slug(EmailCampaign, self.name, self.pk)
        super().save(*args, **kwargs)

    def __str__(self):
        return self.name


class CampaignRecipient(BaseModel):
    """Delivery and engagement state for one contact within one EmailCampaign."""

    STATUS_CHOICES = [
        ("pending", "Chờ gửi"),
        ("sent", "Đã gửi"),
        ("delivered", "Đã nhận"),
        ("opened", "Đã mở"),
        ("clicked", "Đã bấm link"),
        ("bounced", "Bị dội"),
        ("complained", "Báo spam"),
        ("failed", "Lỗi gửi"),
        ("skipped", "Bỏ qua"),
    ]

    campaign = models.ForeignKey(EmailCampaign, on_delete=models.CASCADE, related_name="recipients")
    contact = models.ForeignKey(
        MarketingContact, on_delete=models.CASCADE, related_name="campaign_recipients"
    )
    email = models.EmailField()
    full_name = models.CharField(max_length=200, blank=True)
    token = models.CharField(max_length=40, unique=True, default=new_recipient_token, db_index=True)

    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default="pending", db_index=True)
    email_log = models.ForeignKey(
        EmailLog, null=True, blank=True, on_delete=models.SET_NULL, related_name="campaign_recipients"
    )
    error_message = models.CharField(max_length=500, blank=True)
    sent_at = models.DateTimeField(null=True, blank=True)
    opened_at = models.DateTimeField(null=True, blank=True)
    clicked_at = models.DateTimeField(null=True, blank=True)
    click_count = models.PositiveIntegerField(default=0)
    unsubscribed_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-created_at"]
        unique_together = [("campaign", "contact")]


class CampaignClick(models.Model):
    """Per-link click event for a campaign recipient."""

    campaign = models.ForeignKey(EmailCampaign, on_delete=models.CASCADE, related_name="clicks")
    recipient = models.ForeignKey(CampaignRecipient, on_delete=models.CASCADE, related_name="clicks")
    url = models.URLField(max_length=1000)
    clicked_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-clicked_at"]

    def __str__(self):
        return f"{self.campaign_id} -> {self.url[:60]}"

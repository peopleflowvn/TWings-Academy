import secrets

from django.conf import settings
from django.db import models
from django.utils import timezone

from apps.catalog.models import Cohort, Course, Program
from apps.core.crypto import EncryptedTextField, blind_index
from apps.core.models import BaseModel

from . import stages

# Crockford-style alphabet: no 0/O/1/I/L, safe to read aloud and type into a bank transfer memo.
ORDER_CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ"


def new_order_code() -> str:
    """'TW' + 8 random chars (~40 bits): unguessable, so the public status endpoint can't be enumerated."""
    return "TW" + "".join(secrets.choice(ORDER_CODE_ALPHABET) for _ in range(8))


def new_learner_code() -> str:
    return "HV" + "".join(secrets.choice(ORDER_CODE_ALPHABET) for _ in range(8))


class Learner(BaseModel):
    """
    One person, whatever they register for: identity, contact, education, emergency contact, CV and the
    consultant who looks after them. Each registration to a course or program is an Order linked here;
    the person fields on Order are a copy kept in step (apps.crm.learners), read by SSO, Moodle and the
    class lists.
    """

    code = models.CharField(max_length=20, unique=True, default=new_learner_code, editable=False)
    full_name = models.CharField(max_length=200)
    phone = models.CharField(max_length=32, blank=True)
    phone_index = models.CharField(max_length=20, blank=True, db_index=True, editable=False)
    email = models.EmailField(blank=True, db_index=True)
    # Matching keys (apps.crm.matching): one spelling per mailbox, the name without accents.
    email_index = models.CharField(max_length=254, blank=True, db_index=True, editable=False)
    name_index = models.CharField(max_length=200, blank=True, db_index=True, editable=False)
    birth_date = models.DateField(null=True, blank=True)
    gender = models.CharField(max_length=10, blank=True)
    area = models.CharField(max_length=100, blank=True)
    citizen_id = EncryptedTextField(blank=True)
    citizen_id_index = models.CharField(max_length=64, blank=True, db_index=True, editable=False)
    issued_place = models.CharField(max_length=200, blank=True)
    permanent_address = EncryptedTextField(blank=True)
    current_residence = EncryptedTextField(blank=True)
    education_level = models.CharField(max_length=100, blank=True)
    major = models.CharField(max_length=200, blank=True)
    university = models.CharField(max_length=200, blank=True)
    graduation_year = models.CharField(max_length=10, blank=True)
    contact_person_name = models.CharField(max_length=200, blank=True)
    contact_person_phone = models.CharField(max_length=32, blank=True)
    contact_relation = models.CharField(max_length=50, blank=True)
    cv_link = models.CharField(max_length=500, blank=True)
    # Read from the CV / the bank application form (apps.crm.cv_import), editable on the learner page.
    birth_place = models.CharField(max_length=200, blank=True)
    issued_date = models.DateField(null=True, blank=True)  # of the CCCD
    marital_status = models.CharField(max_length=50, blank=True)
    desired_position = models.CharField(max_length=300, blank=True)
    desired_location = models.CharField(max_length=200, blank=True)
    expected_salary = models.CharField(max_length=100, blank=True)
    work_experience = models.TextField(blank=True)
    certificates = models.TextField(blank=True)
    # What the last CV read gave beyond those fields (schooling, jobs, family…): JSON, encrypted.
    cv_details = EncryptedTextField(blank=True)
    # The consultant who looks after this person (each registration also has its own).
    owner = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="learners"
    )
    note = models.TextField(blank=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self):
        return f"{self.code} – {self.full_name}"

    def save(self, *args, **kwargs):
        from .learners import phone_key
        from .matching import email_key, name_key

        self.citizen_id_index = blind_index(self.citizen_id or "")
        self.phone_index = phone_key(self.phone)
        self.email_index = email_key(self.email)
        self.name_index = name_key(self.full_name)[:200]
        if "update_fields" in kwargs and kwargs["update_fields"] is not None:
            kwargs["update_fields"] = {
                *kwargs["update_fields"],
                "citizen_id_index",
                "phone_index",
                "email_index",
                "name_index",
            }
        super().save(*args, **kwargs)


class StudentReferral(BaseModel):
    """A referral submitted by an MSB/ROX staff member or another referrer."""

    referrer_name = models.CharField(max_length=200)
    referrer_email = models.EmailField(max_length=254)
    referrer_phone = models.CharField(max_length=32)
    student_name = models.CharField(max_length=200)
    student_phone = models.CharField(max_length=32)
    student_email = models.EmailField(max_length=254)
    status = models.CharField(max_length=30, default="new", db_index=True)
    source = models.CharField(max_length=100, default="homepage_referral")

    class Meta:
        ordering = ["-created_at"]

    def __str__(self):
        return f"{self.student_name} – {self.referrer_name}"


class Order(BaseModel):
    """
    One registration of a learner to a course or program: from first contact (a lead) through
    consultation, payment, learning and job placement. The person's details live on Learner; the
    contact typed for this registration (name, phone, e-mail) is kept here, as SSO and e-mails use it.
    """

    STATUS_CHOICES = [
        ("pending", "Chờ thanh toán"),
        ("paid", "Đã thanh toán"),
        ("cancelled", "Đã hủy"),
        ("refunded", "Đã hoàn tiền"),
    ]
    PAYMENT_METHOD_CHOICES = [
        ("vietqr", "VietQR"),
        ("free", "Miễn phí"),
        ("card", "Thẻ"),
        ("transfer", "Chuyển khoản"),
        ("cash", "Tiền mặt"),
        ("bundle", "Trong gói chương trình"),
    ]

    order_code = models.CharField(max_length=20, unique=True, default=new_order_code, editable=False)
    # The person who registers (one learner, any number of registrations).
    learner = models.ForeignKey(
        Learner, null=True, blank=True, on_delete=models.SET_NULL, related_name="orders"
    )
    course = models.ForeignKey(
        Course, null=True, blank=True, on_delete=models.SET_NULL, related_name="orders"
    )
    course_title = models.CharField(max_length=300, blank=True)
    cohort = models.ForeignKey(
        Cohort, null=True, blank=True, on_delete=models.SET_NULL, related_name="orders"
    )
    batch_cohort = models.CharField(max_length=200, blank=True)
    # A program order is paid once; each of its courses gets a component order (parent = the program
    # order, amount 0) so intakes and LMS enrolment work per course exactly like single purchases.
    program = models.ForeignKey(
        Program, null=True, blank=True, on_delete=models.SET_NULL, related_name="orders"
    )
    parent = models.ForeignKey(
        "self", null=True, blank=True, on_delete=models.CASCADE, related_name="components"
    )
    installment_count = models.PositiveSmallIntegerField(default=1)
    refunded_amount = models.PositiveBigIntegerField(default=0)
    # May the learner study? Paid in full, or (installment plan) first installment paid. Kept by save().
    learning_access = models.BooleanField(default=False, db_index=True)

    amount = models.PositiveBigIntegerField(default=0)
    original_amount = models.PositiveBigIntegerField(default=0)
    discount_amount = models.PositiveBigIntegerField(default=0)
    discount_code = models.CharField(max_length=50, blank=True)
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default="pending", db_index=True)
    payment_method = models.CharField(max_length=20, choices=PAYMENT_METHOD_CHOICES, default="vietqr")
    paid_at = models.DateTimeField(null=True, blank=True)
    # Checkout (pay online): the price, coupon and seat are held until then; unpaid after it, the
    # order is cancelled (expire_checkouts) and a later transfer goes to finance as unmatched.
    hold_expires_at = models.DateTimeField(null=True, blank=True, db_index=True)

    # Contact typed for this registration (the learner's details: Learner)
    customer_name = models.CharField(max_length=200)
    customer_phone = models.CharField(max_length=32, blank=True, db_index=True)
    customer_email = models.EmailField(blank=True, db_index=True)
    campaign_code = models.CharField(max_length=50, blank=True)
    referrer_name = models.CharField(max_length=200, blank=True)
    referrer_phone = models.CharField(max_length=32, blank=True)
    referrer_staff_code = models.CharField(max_length=50, blank=True)

    # Referral and consultation
    source = models.CharField(max_length=100, blank=True)
    consult_need = models.TextField(blank=True)
    interested_course = models.CharField(max_length=300, blank=True)
    pic = models.CharField(max_length=100, blank=True)
    assigned_to = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="assigned_orders",
    )
    interest_level = models.CharField(max_length=30, blank=True)
    crm_status = models.CharField(
        max_length=40,
        default=stages.POTENTIAL,
        db_index=True,
        help_text="The stage's code (apps.crm.stages).",
    )
    consult_detail = models.TextField(blank=True)

    # Tuition (payments, installments and refunds have their own models)
    tuition_fee = models.PositiveBigIntegerField(default=0)
    total_receivable = models.PositiveBigIntegerField(default=0)
    total_paid_amount = models.PositiveBigIntegerField(default=0)

    # Learning (Moodle enrolment and certificates: apps.lms; jobs: Placement)
    training_status = models.CharField(max_length=30, blank=True)

    # Step 4 – first response to a new lead (commitment: settings.LEAD_RESPONSE_HOURS).
    response_due_at = models.DateTimeField(null=True, blank=True)
    first_response_at = models.DateTimeField(null=True, blank=True)
    # Overdue first response: the consultant was reminded / the lead managers were alerted.
    overdue_alerted_at = models.DateTimeField(null=True, blank=True)
    escalated_at = models.DateTimeField(null=True, blank=True)
    # Why the registration was lost (a closed stage, apps.crm.stages), for the lost-reason report.
    lost_reason = models.CharField(max_length=200, blank=True)
    # Step 5 – terms of service accepted at checkout (version of /dieu-khoan).
    terms_accepted_at = models.DateTimeField(null=True, blank=True)
    terms_version = models.CharField(max_length=20, blank=True)
    # Step 6 – the learner completed the enrolment file from the learner account.
    dossier_submitted_at = models.DateTimeField(null=True, blank=True)

    # Where the lead came from: first and last touch (utm_*, referrer, landing page, ?ref= code),
    # captured in the visitor's browser and sent with the form (apps.crm.attribution).
    attribution = models.JSONField(default=dict, blank=True)

    # Consent to personal-data processing (Nghị định 13/2023/NĐ-CP), captured by the public form
    privacy_consent_at = models.DateTimeField(null=True, blank=True)
    privacy_consent_version = models.CharField(max_length=20, blank=True)

    # Same learner, same course, still open (apps.crm.learners.active_duplicates): kind "same"; or a
    # learner that may be the same person (LearnerMatch, staff to decide) on the course: kind "possible".
    is_duplicate = models.BooleanField(default=False)
    duplicate_kind = models.CharField(max_length=10, blank=True)
    duplicate_note = models.CharField(max_length=300, blank=True)
    duplicate_match = models.ForeignKey(
        "LearnerMatch", null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )

    class Meta:
        ordering = ["-created_at"]
        indexes = [models.Index(fields=["crm_status", "-created_at"])]

    def __str__(self):
        return f"{self.order_code} – {self.customer_name}"

    def save(self, *args, **kwargs):
        if self.course_id and not self.course_title:
            self.course_title = self.course.title
        if self.cohort_id and not self.batch_cohort:
            self.batch_cohort = self.cohort.name
        self.learning_access = self.compute_learning_access()
        if "update_fields" in kwargs and kwargs["update_fields"] is not None:
            kwargs["update_fields"] = {*kwargs["update_fields"], "learning_access"}
        super().save(*args, **kwargs)

    def compute_learning_access(self) -> bool:
        if self.parent_id:
            return Order.objects.filter(pk=self.parent_id, learning_access=True).exists()
        if self.status == "paid":
            return True
        if self.status != "pending" or self.installment_count <= 1 or not self.pk:
            return False
        first = self.installments.order_by("sequence").first()
        return first is not None and self.total_paid_amount >= first.amount

    @property
    def is_program_order(self) -> bool:
        return bool(self.program_id and not self.parent_id)

    def amount_due_now(self) -> int:
        """What the learner should transfer now: the next installment (minus any overpayment) or the rest."""
        if self.status != "pending":
            return 0
        if self.installment_count > 1:
            running = 0
            for installment in self.installments.order_by("sequence"):
                running += installment.amount
                if running > self.total_paid_amount:
                    return running - self.total_paid_amount
            return 0
        return max((self.total_receivable or self.amount) - self.total_paid_amount, 0)

    def recompute_payment_totals(self):
        self.total_paid_amount = sum(p.amount for p in self.payments.all())
        receivable = self.total_receivable or self.amount
        if receivable and self.total_paid_amount >= receivable:
            self.status = "paid"
        if self.installment_count > 1:
            running = 0
            for installment in self.installments.order_by("sequence"):
                running += installment.amount
                if installment.paid_at is None and self.total_paid_amount >= running:
                    installment.paid_at = timezone.now()
                    installment.save(update_fields=["paid_at", "updated_at"])
        # The stage follows the money: paid in full / in part once they may study.
        if self.compute_learning_access():
            self.crm_status = stages.paid_stage(self)


class Installment(BaseModel):
    """One scheduled payment of an installment order. Paid in order, from the order's cumulative total."""

    order = models.ForeignKey(Order, on_delete=models.CASCADE, related_name="installments")
    sequence = models.PositiveSmallIntegerField()
    amount = models.PositiveBigIntegerField()
    due_date = models.DateField()
    paid_at = models.DateTimeField(null=True, blank=True)
    reminded_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["order", "sequence"]
        constraints = [models.UniqueConstraint(fields=["order", "sequence"], name="uniq_installment_seq")]


class Activity(BaseModel):
    TYPE_CHOICES = [
        ("call", "Gọi điện"),
        ("zalo", "Zalo"),
        ("email", "Email"),
        ("meeting", "Gặp mặt"),
        ("note", "Ghi chú"),
        ("agent_research", "Nghiên cứu"),
        ("payment", "Thanh toán"),
    ]

    order = models.ForeignKey(Order, on_delete=models.CASCADE, related_name="timeline_activities")
    type = models.CharField(max_length=20, choices=TYPE_CHOICES, default="note")
    title = models.CharField(max_length=300)
    content = models.TextField(blank=True)
    actor = models.CharField(max_length=200, blank=True)
    actor_user = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL)

    class Meta:
        ordering = ["-created_at"]


class FollowupTask(BaseModel):
    PRIORITY_CHOICES = [("high", "Cao"), ("medium", "Trung bình"), ("low", "Thấp")]

    order = models.ForeignKey(Order, on_delete=models.CASCADE, related_name="followup_tasks")
    title = models.CharField(max_length=300)
    due_date = models.DateField(null=True, blank=True)
    priority = models.CharField(max_length=10, choices=PRIORITY_CHOICES, default="medium")
    is_completed = models.BooleanField(default=False)
    # The staff member who has to do it (defaults to the lead's consultant); none = the lead managers.
    owner = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="crm_tasks"
    )
    assigned_to = models.CharField(max_length=100, blank=True)  # the owner's name, for display

    class Meta:
        ordering = ["is_completed", "due_date"]

    def save(self, *args, **kwargs):
        if self._state.adding and self.owner_id is None and self.order.assigned_to_id:
            self.owner_id = self.order.assigned_to_id
        if self.owner_id:
            self.assigned_to = (self.owner.name or self.owner.email)[:100]
        super().save(*args, **kwargs)


class Appointment(BaseModel):
    """A consultation booked with a lead (call, Zalo, online meeting or at the office)."""

    CHANNEL_CHOICES = [
        ("call", "Gọi điện"),
        ("zalo", "Zalo"),
        ("online", "Họp online"),
        ("office", "Tại văn phòng"),
    ]
    STATUS_CHOICES = [
        ("planned", "Đã hẹn"),
        ("done", "Đã tư vấn"),
        ("no_show", "Khách không đến"),
        ("cancelled", "Đã hủy"),
    ]

    order = models.ForeignKey(Order, on_delete=models.CASCADE, related_name="appointments")
    starts_at = models.DateTimeField()
    duration_minutes = models.PositiveSmallIntegerField(default=30)
    channel = models.CharField(max_length=20, choices=CHANNEL_CHOICES, default="call")
    location = models.CharField(max_length=300, blank=True)  # address or meeting link
    note = models.TextField(blank=True)
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default="planned", db_index=True)
    staff = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL)
    reminded_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["starts_at"]


class InvoiceRequest(BaseModel):
    """A learner / company asks for a VAT invoice; finance issues it in the e-invoice software."""

    STATUS_CHOICES = [("requested", "Chờ xuất"), ("issued", "Đã xuất"), ("cancelled", "Đã hủy")]

    order = models.OneToOneField(Order, on_delete=models.CASCADE, related_name="invoice_request")
    buyer_type = models.CharField(
        max_length=20, choices=[("company", "Công ty"), ("person", "Cá nhân")], default="company"
    )
    company_name = models.CharField(max_length=300, blank=True)
    tax_code = models.CharField(max_length=20, blank=True)
    address = models.CharField(max_length=500, blank=True)
    email = models.EmailField()
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default="requested", db_index=True)
    invoice_number = models.CharField(max_length=50, blank=True)
    issued_at = models.DateTimeField(null=True, blank=True)
    issued_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL)

    class Meta:
        ordering = ["-created_at"]


class Placement(BaseModel):
    """
    Journey steps 9-10: a graduate referred to a job at a partner bank (MSB by default), from
    shortlist to interview, offer and start, then probation and the job-guarantee period.
    """

    STAGE_CHOICES = [
        ("shortlisted", "Đề cử"),
        ("submitted", "Đã gửi hồ sơ"),
        ("interview", "Phỏng vấn"),
        ("offer", "Nhận offer"),
        ("hired", "Đã nhận việc"),
        ("rejected", "Không đạt"),
        ("withdrawn", "Ứng viên rút"),
    ]
    PROBATION_CHOICES = [("", "Chưa đánh giá"), ("passed", "Qua thử việc"), ("failed", "Không qua thử việc")]

    order = models.ForeignKey(Order, on_delete=models.CASCADE, related_name="placements")
    # The class whose job opening the referral fills (its job title / unit / income), if any.
    opening = models.ForeignKey(
        Cohort, null=True, blank=True, on_delete=models.SET_NULL, related_name="placements"
    )
    employer = models.CharField(max_length=200, default="MSB")
    unit = models.CharField(max_length=200, blank=True)  # branch / division
    job_title = models.CharField(max_length=200, blank=True)
    stage = models.CharField(max_length=20, choices=STAGE_CHOICES, default="shortlisted", db_index=True)
    interview_at = models.DateTimeField(null=True, blank=True)
    interview_location = models.CharField(max_length=300, blank=True)
    feedback = models.TextField(blank=True)
    offer_salary = models.CharField(max_length=100, blank=True)
    start_date = models.DateField(null=True, blank=True)
    probation_end = models.DateField(null=True, blank=True)
    probation_result = models.CharField(max_length=10, choices=PROBATION_CHOICES, blank=True)
    guarantee_until = models.DateField(null=True, blank=True)
    left_at = models.DateField(null=True, blank=True)
    left_reason = models.CharField(max_length=300, blank=True)
    rejection_reason = models.CharField(max_length=300, blank=True)
    staff = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL)
    submitted_at = models.DateTimeField(null=True, blank=True)
    decided_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-created_at"]


class PartnerShare(BaseModel):
    """A time-limited link for the partner's HR: see the referred candidates and record results."""

    token_hash = models.CharField(max_length=64, unique=True)
    employer = models.CharField(max_length=200, default="MSB")
    title = models.CharField(max_length=200)
    placements = models.ManyToManyField(Placement, related_name="shares")
    allow_cv = models.BooleanField(default=True)
    expires_at = models.DateTimeField()
    revoked_at = models.DateTimeField(null=True, blank=True)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL)
    last_viewed_at = models.DateTimeField(null=True, blank=True)
    view_count = models.PositiveIntegerField(default=0)

    class Meta:
        ordering = ["-created_at"]

    @property
    def active(self) -> bool:
        return self.revoked_at is None and self.expires_at > timezone.now()


class ListItem(BaseModel):
    """
    One value of an option list (danh mục) the /app forms offer: sources, provinces, schools, course
    categories… (the lists and the fields they fill: apps.crm.lists). Edited in /app → Hệ thống → Danh mục;
    a hidden value stays on the records that have it but is no longer offered.
    """

    kind = models.CharField(max_length=40, db_index=True)
    value = models.CharField(max_length=300)
    # The CRM stages only (apps.crm.stages): the fixed code a registration keeps, and what the stage does.
    code = models.CharField(max_length=40, blank=True, default="")
    group = models.CharField(max_length=20, blank=True, default="")
    position = models.PositiveIntegerField(default=0)
    is_active = models.BooleanField(default=True)

    class Meta:
        ordering = ["kind", "position", "value"]
        constraints = [models.UniqueConstraint(fields=["kind", "value"], name="crm_listitem_kind_value")]

    def __str__(self):
        return f"{self.kind}: {self.value}"


class LearnerMatch(BaseModel):
    """
    Two learner records that may be one person (apps.crm.matching), for staff to decide: same person ->
    merged (the pair goes with the merged record), other people -> dismissed and never asked again.
    """

    STATUS_CHOICES = [("open", "Chờ xác nhận"), ("dismissed", "Khác người")]

    learner_a = models.ForeignKey(Learner, on_delete=models.CASCADE, related_name="+")
    learner_b = models.ForeignKey(Learner, on_delete=models.CASCADE, related_name="+")
    reason = models.CharField(max_length=200)
    status = models.CharField(max_length=10, choices=STATUS_CHOICES, default="open", db_index=True)
    decided_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )

    class Meta:
        ordering = ["-created_at"]
        constraints = [models.UniqueConstraint(fields=["learner_a", "learner_b"], name="uniq_learner_match")]

    def other(self, learner_id):
        return self.learner_b if str(self.learner_a_id) == str(learner_id) else self.learner_a

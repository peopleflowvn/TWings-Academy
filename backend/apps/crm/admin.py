from django.contrib import admin

from .models import Activity, FollowupTask, Learner, Order, StudentReferral


class ActivityInline(admin.TabularInline):
    model = Activity
    extra = 0
    fields = ["type", "title", "content", "actor", "created_at"]
    readonly_fields = ["created_at"]


@admin.register(Order)
class OrderAdmin(admin.ModelAdmin):
    list_display = [
        "order_code",
        "customer_name",
        "course_title",
        "crm_status",
        "status",
        "amount",
        "created_at",
    ]
    list_filter = ["crm_status", "status", "source"]
    search_fields = ["order_code", "customer_name", "customer_phone", "customer_email"]
    readonly_fields = ["order_code", "privacy_consent_at", "privacy_consent_version"]
    raw_id_fields = ["learner", "parent"]
    inlines = [ActivityInline]


@admin.register(Learner)
class LearnerAdmin(admin.ModelAdmin):
    list_display = ["code", "full_name", "phone", "email", "owner", "created_at"]
    search_fields = ["code", "full_name", "phone", "email"]
    readonly_fields = ["code", "citizen_id_index", "phone_index"]


admin.site.register(FollowupTask, list_display=["title", "order", "due_date", "is_completed"])


@admin.register(StudentReferral)
class StudentReferralAdmin(admin.ModelAdmin):
    list_display = [
        "student_name",
        "student_phone",
        "referrer_name",
        "referrer_email",
        "status",
        "created_at",
    ]
    list_filter = ["status", "created_at"]
    search_fields = ["student_name", "student_phone", "student_email", "referrer_name", "referrer_email"]

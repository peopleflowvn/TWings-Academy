"""Authenticated staff (CMS) endpoints. Every view enforces RBAC permission codes."""

from django.db import transaction
from django.urls import include, path
from rest_framework.routers import SimpleRouter

from apps.accounts.views import StaffUserViewSet
from apps.catalog.views import (
    CohortSessionsView,
    CohortViewSet,
    CouponViewSet,
    CourseReviewViewSet,
    CourseViewSet,
    InstructorViewSet,
    IntakesOverviewView,
    PartnerViewSet,
    ProgramViewSet,
)
from apps.cms.views import ArticleViewSet, HeroBannerViewSet, SiteConfigViewSet
from apps.core.dashboard import BackgroundTasksView, DashboardView, RetryBackgroundTaskView, SystemHealthView
from apps.core.reports import ReportsView
from apps.core.uploads import FontUploadView, ImageImportView, ImageUploadView
from apps.core.views import AuditLogViewSet
from apps.crm.learner_views import LearnerMatchViewSet, LearnerViewSet
from apps.crm.list_views import (
    CrmListsView,
    ListItemView,
    ListKindView,
    ListOrderView,
    ListReplaceView,
    ListsAdminView,
)
from apps.crm.placement_views import (
    CandidatesView,
    OutcomesView,
    PlacementListView,
    PlacementMoveView,
    PlacementOutcomeView,
    ShareListView,
    ShareRevokeView,
)
from apps.crm.views import (
    AppointmentViewSet,
    CohortRolloverView,
    CohortRosterView,
    ConsultantsView,
    InvoiceRequestViewSet,
    JourneysView,
    MyDayView,
    OrderCvView,
    OrderViewSet,
)
from apps.marketing.views import (
    AudienceListViewSet,
    ContactImportBatchViewSet,
    ContactTagViewSet,
    EmailCampaignViewSet,
    MarketingContactViewSet,
    MarketingTemplateViewSet,
)
from apps.notifications.views import (
    EmailConnectionCheckView,
    EmailLogViewSet,
    EmailSettingsView,
    EmailStatsView,
    EmailTemplateViewSet,
    PreviewEmailView,
    SendEmailView,
    TestSendEmailView,
)
from apps.payments.views import (
    BankTransactionViewSet,
    ConfirmManualPaymentView,
    FastTrackView,
    InstallmentScheduleView,
    OrderBillingView,
    RefundOrderView,
    RestoreTransactionView,
)

router = SimpleRouter()
router.register("users", StaffUserViewSet, basename="staff-user")
router.register("courses", CourseViewSet, basename="staff-course")
router.register("programs", ProgramViewSet, basename="staff-program")
router.register("instructors", InstructorViewSet, basename="staff-instructor")
router.register("partners", PartnerViewSet, basename="staff-partner")
router.register("cohorts", CohortViewSet, basename="staff-cohort")
router.register("coupons", CouponViewSet, basename="staff-coupon")
router.register("reviews", CourseReviewViewSet, basename="staff-review")
router.register("articles", ArticleViewSet, basename="staff-article")
router.register("banners", HeroBannerViewSet, basename="staff-banner")
router.register("site-config", SiteConfigViewSet, basename="staff-site-config")
router.register("orders", OrderViewSet, basename="staff-order")
router.register("learner-matches", LearnerMatchViewSet, basename="staff-learner-match")
router.register("learners", LearnerViewSet, basename="staff-learner")
router.register("appointments", AppointmentViewSet, basename="staff-appointment")
router.register("invoices", InvoiceRequestViewSet, basename="staff-invoice")
router.register("email-templates", EmailTemplateViewSet, basename="staff-email-template")
router.register("email-logs", EmailLogViewSet, basename="staff-email-log")
router.register("transactions", BankTransactionViewSet, basename="staff-transaction")
router.register("audit-logs", AuditLogViewSet, basename="staff-audit-log")
router.register("marketing/lists", AudienceListViewSet, basename="staff-marketing-list")
router.register("marketing/tags", ContactTagViewSet, basename="staff-marketing-tag")
router.register("marketing/contacts", MarketingContactViewSet, basename="staff-marketing-contact")
router.register("marketing/import-batches", ContactImportBatchViewSet, basename="staff-marketing-import")
router.register("marketing/templates", MarketingTemplateViewSet, basename="staff-marketing-template")
router.register("marketing/campaigns", EmailCampaignViewSet, basename="staff-marketing-campaign")

urlpatterns = [
    path("emails/send/", transaction.non_atomic_requests(SendEmailView.as_view()), name="staff-email-send"),
    path(
        "emails/test-send/",
        transaction.non_atomic_requests(TestSendEmailView.as_view()),
        name="staff-email-test-send",
    ),
    path("emails/preview/", PreviewEmailView.as_view(), name="staff-email-preview"),
    path("emails/settings/", EmailSettingsView.as_view(), name="staff-email-settings"),
    path(
        "emails/settings/check/",
        transaction.non_atomic_requests(EmailConnectionCheckView.as_view()),
        name="staff-email-check",
    ),
    path("emails/stats/", EmailStatsView.as_view(), name="staff-email-stats"),
    path("uploads/images/", ImageUploadView.as_view(), name="staff-image-upload"),
    path("uploads/images/import/", ImageImportView.as_view(), name="staff-image-import"),
    path("uploads/fonts/", FontUploadView.as_view(), name="staff-font-upload"),
    path(
        "orders/<str:pk>/confirm-payment/", ConfirmManualPaymentView.as_view(), name="staff-confirm-payment"
    ),
    path("orders/<str:pk>/fast-track/", FastTrackView.as_view(), name="staff-order-fast-track"),
    path("orders/<str:pk>/installments/", InstallmentScheduleView.as_view(), name="staff-order-installments"),
    path("orders/<str:pk>/billing/", OrderBillingView.as_view(), name="staff-order-billing"),
    path("orders/<str:pk>/refund/", RefundOrderView.as_view(), name="staff-order-refund"),
    path(
        "transactions/<str:pk>/restore/", RestoreTransactionView.as_view(), name="staff-transaction-restore"
    ),
    path("intakes/", IntakesOverviewView.as_view(), name="staff-intakes"),
    path("cohorts/<str:pk>/sessions/", CohortSessionsView.as_view(), name="staff-cohort-sessions"),
    path("cohorts/<str:pk>/roster/", CohortRosterView.as_view(), name="staff-cohort-roster"),
    path("orders/<str:pk>/cv/", OrderCvView.as_view(), name="staff-order-cv"),
    path("consultants/", ConsultantsView.as_view(), name="staff-consultants"),
    path("crm/lists/", CrmListsView.as_view(), name="staff-crm-lists"),
    path("lists/", ListsAdminView.as_view(), name="staff-lists"),
    path("lists/items/<str:pk>/", ListItemView.as_view(), name="staff-list-item"),
    path("lists/<str:kind>/", ListKindView.as_view(), name="staff-list-kind"),
    path("lists/<str:kind>/order/", ListOrderView.as_view(), name="staff-list-order"),
    path("lists/<str:kind>/replace/", ListReplaceView.as_view(), name="staff-list-replace"),
    path("my-day/", MyDayView.as_view(), name="staff-my-day"),
    path("cohorts/<str:pk>/rollover/", CohortRolloverView.as_view(), name="staff-cohort-rollover"),
    path("lms/", include("apps.lms.urls")),
    path("corporate/", include("apps.corporate.urls")),
    path("placements/", PlacementListView.as_view(), name="staff-placements"),
    path("placements/candidates/", CandidatesView.as_view(), name="staff-placement-candidates"),
    path("placements/outcomes/", OutcomesView.as_view(), name="staff-placement-outcomes"),
    path("placements/shares/", ShareListView.as_view(), name="staff-placement-shares"),
    path(
        "placements/shares/<str:pk>/revoke/", ShareRevokeView.as_view(), name="staff-placement-share-revoke"
    ),
    path("placements/<str:pk>/move/", PlacementMoveView.as_view(), name="staff-placement-move"),
    path("placements/<str:pk>/outcome/", PlacementOutcomeView.as_view(), name="staff-placement-outcome"),
    path("dashboard/", DashboardView.as_view(), name="staff-dashboard"),
    path("reports/", ReportsView.as_view(), name="staff-reports"),
    path("journeys/", JourneysView.as_view(), name="staff-journeys"),
    path("system/health/", SystemHealthView.as_view(), name="staff-system-health"),
    path("system/tasks/", BackgroundTasksView.as_view(), name="staff-system-tasks"),
    path(
        "system/tasks/<uuid:task_id>/retry/",
        RetryBackgroundTaskView.as_view(),
        name="staff-system-task-retry",
    ),
    *router.urls,
]

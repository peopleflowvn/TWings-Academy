"""Staff API of learners: the list, one learner's page (details, registrations, history), edit, merge."""

from django.db.models import Count, Max, Q
from django.shortcuts import get_object_or_404
from rest_framework import mixins, serializers, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.response import Response

from apps.accounts.permissions import ActionPermission
from apps.accounts.rbac import has_perm_code
from apps.core.models import audit

from .learners import CONTACT_FIELDS, PERSON_FIELDS, merge_learners, update_learner
from .lists import PERSON_LIST_FIELDS, NormalizeListFields
from .models import Activity, Appointment, Learner, Order, Placement

# Identity documents, addresses and what the CV told: on one learner's page only, never in the list.
PRIVATE_FIELDS = ("citizen_id", "permanent_address", "current_residence", "cv_details", "work_experience")


class LearnerSerializer(NormalizeListFields, serializers.ModelSerializer):
    list_fields = PERSON_LIST_FIELDS
    owner_name = serializers.CharField(source="owner.name", read_only=True, default="")
    registrations = serializers.IntegerField(read_only=True, default=0)
    paid_registrations = serializers.IntegerField(read_only=True, default=0)
    last_registration_at = serializers.DateTimeField(read_only=True, default=None)
    cv_details = serializers.SerializerMethodField()
    has_cv = serializers.SerializerMethodField()

    def get_cv_details(self, learner) -> dict:
        import json

        try:
            return json.loads(learner.cv_details) if learner.cv_details else {}
        except ValueError:
            return {}

    def get_has_cv(self, learner) -> bool:
        return learner.cv_link.startswith("private:")

    class Meta:
        model = Learner
        exclude = ["citizen_id_index", "phone_index", "email_index", "name_index"]
        read_only_fields = ["code", "owner", "created_at", "updated_at"]

    def to_representation(self, instance):
        data = super().to_representation(instance)
        view = self.context.get("view")
        if getattr(view, "action", None) == "list":
            for field in PRIVATE_FIELDS:
                data.pop(field, None)
        return data


def _registration(o: Order) -> dict:
    enrollment = getattr(o, "lms_enrollment", None)
    return {
        "id": o.pk,
        "order_code": o.order_code,
        "course_title": o.course_title,
        "batch_cohort": o.batch_cohort,
        "campaign_code": o.campaign_code,
        "crm_status": o.crm_status,
        "status": o.status,
        "amount": o.total_receivable or o.amount,
        "total_paid_amount": o.total_paid_amount,
        "learning_access": o.learning_access,
        "pic": o.pic,
        "source": o.source,
        "training_status": o.training_status,
        "lms_status": enrollment.get_status_display() if enrollment else "",
        "progress": enrollment.progress if enrollment else None,
        "created_at": o.created_at,
    }


class LearnerViewSet(
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    mixins.UpdateModelMixin,
    mixins.DestroyModelMixin,
    viewsets.GenericViewSet,
):
    serializer_class = LearnerSerializer
    permission_classes = [ActionPermission]
    permission_map = {
        "list": ["crm.view_leads"],
        "retrieve": ["crm.view_leads"],
        "update": ["crm.edit_status"],
        "partial_update": ["crm.edit_status"],
        "merge": ["crm.assign_pic"],
        "cv": ["crm.view_leads"],  # download; upload / read again: crm.edit_status (checked in the action)
        "destroy": ["crm.delete_lead"],  # and super admin only (perform_destroy)
    }
    filterset_fields = ["owner"]
    search_fields = ["code", "full_name", "phone", "email", "university"]
    ordering_fields = ["created_at", "full_name", "last_registration_at"]

    def get_queryset(self):
        qs = Learner.objects.select_related("owner").annotate(
            registrations=Count("orders", filter=Q(orders__parent__isnull=True), distinct=True),
            paid_registrations=Count(
                "orders", filter=Q(orders__parent__isnull=True, orders__status="paid"), distinct=True
            ),
            last_registration_at=Max("orders__created_at"),
        )
        if self.request.query_params.get("mine"):
            qs = qs.filter(owner=self.request.user)
        return qs.order_by("-last_registration_at", "-created_at")

    def perform_destroy(self, instance):
        """A learner and every registration of theirs, for good: super admin only (apps.crm.deletion)."""
        from apps.core.models import audit

        from .deletion import delete_learner, is_super_admin

        if not is_super_admin(self.request.user):
            raise PermissionDenied("Chỉ Super Admin được xóa hẳn học viên.")
        audit(self.request, "learner.delete", instance, code=instance.code, name=instance.full_name)
        delete_learner(instance)

    def retrieve(self, request, *args, **kwargs):
        learner = self.get_object()
        orders = list(
            learner.orders.filter(parent__isnull=True)
            .select_related("lms_enrollment")
            .order_by("-created_at")
        )
        order_ids = list(learner.orders.values_list("pk", flat=True))
        codes = {o.pk: (o.order_code, o.course_title) for o in learner.orders.all()}
        emails = _email_history(learner, order_ids, codes)
        # An e-mail sent by hand from the lead workspace also left an activity: the log row says more.
        by_hand = {(e["order_id"], e["email"]["subject"]) for e in emails if e["email"]["sent_by"]}
        history = [
            {
                "id": a.pk,
                "type": a.type,
                "title": a.title,
                "content": a.content,
                "actor": a.actor,
                "timestamp": a.created_at,
                "order_id": a.order_id,
                "order_code": codes.get(a.order_id, ("", ""))[0],
                "course_title": codes.get(a.order_id, ("", ""))[1],
                "email": None,
            }
            for a in Activity.objects.filter(order_id__in=order_ids).order_by("-created_at")[:200]
            if not (
                a.type == "email"
                and _activity_subject(a.title)
                and (a.order_id, _activity_subject(a.title)) in by_hand
            )
        ]
        history = sorted(history + emails, key=lambda h: h["timestamp"], reverse=True)[:300]
        appointments = [
            {
                "id": a.pk,
                "order_id": a.order_id,
                "starts_at": a.starts_at,
                "channel": a.get_channel_display(),
                "status": a.get_status_display(),
                "staff_name": a.staff.name if a.staff else "",
                "note": a.note,
            }
            for a in Appointment.objects.filter(order_id__in=order_ids)
            .select_related("staff")
            .order_by("-starts_at")
        ]
        placements = [
            {
                "id": p.pk,
                "order_id": p.order_id,
                "employer": p.employer,
                "job_title": p.job_title,
                "stage": p.get_stage_display(),
                "start_date": p.start_date,
            }
            for p in Placement.objects.filter(order_id__in=order_ids).order_by("-created_at")
        ]
        data = self.get_serializer(learner).data
        data.update(
            {
                "registrations": [_registration(o) for o in orders],
                "history": history,
                "appointments": appointments,
                "placements": placements,
            }
        )
        return Response(data)

    def perform_update(self, serializer):
        learner = serializer.instance
        values = {
            k: v for k, v in serializer.validated_data.items() if k in PERSON_FIELDS or k in CONTACT_FIELDS
        }
        if "owner_id" in self.request.data:
            if not has_perm_code(self.request.user, "crm.assign_pic"):
                raise PermissionDenied("Cần quyền crm.assign_pic để đổi tư vấn viên phụ trách.")
            owner = self.request.data.get("owner_id") or None
            learner.owner_id = owner
            learner.save(update_fields=["owner", "updated_at"])
        if "note" in serializer.validated_data:
            learner.note = serializer.validated_data["note"]
            learner.save(update_fields=["note", "updated_at"])
        update_learner(learner, values)  # and every registration of the person
        audit(self.request, "learner.update", learner, fields=sorted(values))

    @action(detail=True, methods=["get", "post"], parser_classes=[MultiPartParser, FormParser, JSONParser])
    def cv(self, request, pk=None):
        """
        GET: the learner's CV file. POST: a CV (`file`; none = the one kept, read again) is kept in private
        storage and read (apps.crm.cv_import): what it says comes back for staff to review and save.
        """
        import json
        import secrets

        from django.core.files.base import ContentFile
        from django.core.files.storage import storages
        from django.http import FileResponse, Http404

        from .cv_import import EXTENSIONS, CvError, extract, kind_of
        from .lists import values

        learner = self.get_object()
        storage = storages["private"]
        kept = learner.cv_link.removeprefix("private:") if learner.cv_link.startswith("private:") else ""
        if request.method == "GET":
            if not kept:
                raise Http404
            audit(request, "learner.cv_download", learner)
            ext = kept.rsplit(".", 1)[-1]
            return FileResponse(
                storage.open(kept, "rb"), as_attachment=True, filename=f"CV-{learner.code}.{ext}"
            )
        if not has_perm_code(request.user, "crm.edit_status"):
            raise PermissionDenied("Cần quyền sửa hồ sơ học viên.")
        upload = request.FILES.get("file")
        if upload is None and not kept:
            return Response({"detail": "Chọn tệp CV."}, status=400)
        if upload is not None:
            data = upload.read()
        else:
            with storage.open(kept, "rb") as f:
                data = f.read()
        try:
            kind = kind_of(data)
        except CvError as exc:
            return Response({"detail": str(exc)}, status=400)
        provinces = values("province", include_hidden=True)
        try:
            result = extract(data, provinces, values("gender", include_hidden=True))
        except CvError as exc:  # too big, a scan: the file is still worth keeping (a scan)
            if "quá lớn" in str(exc):
                return Response({"detail": str(exc)}, status=400)
            result = {"format": kind, "fields": {}, "details": {}, "warning": str(exc)}
        if upload is not None:
            name = storage.save(
                f"cv/{learner.pk}/{secrets.token_hex(8)}.{EXTENSIONS[kind]}", ContentFile(data)
            )
            if kept:
                storage.delete(kept)
            learner.cv_link = f"private:{name}"
            order = learner.orders.filter(parent__isnull=True).order_by("-created_at").first()
            if order is not None:
                Activity.objects.create(
                    order=order,
                    type="note",
                    title=f"Tải lên CV: {upload.name[:120]}",
                    actor=request.user.name or request.user.email,
                    actor_user=request.user,
                )
        learner.cv_details = json.dumps(result["details"], ensure_ascii=False) if result["details"] else ""
        learner.save(update_fields=["cv_link", "cv_details", "updated_at"])
        audit(
            request, "learner.cv_read", learner, uploaded=upload is not None, fields=sorted(result["fields"])
        )
        return Response(result)

    @action(detail=True, methods=["post"])
    def merge(self, request, pk=None):
        """Same person recorded twice: ?other=<id> joins this learner (registrations, history)."""
        keep = self.get_object()
        other = get_object_or_404(Learner, pk=str(request.data.get("other", "")))
        if other.pk == keep.pk:
            return Response({"detail": "Chọn một hồ sơ khác để gộp."}, status=400)
        merge_learners(keep, other, request)
        return self.retrieve(request, pk=keep.pk)


def _activity_subject(title: str) -> str:
    """The subject in the activity an e-mail sent by hand leaves ("Email: <subject>")."""
    for prefix in ("Email: ", "Email chưa gửi (máy chủ chưa cấu hình Resend): "):
        if title.startswith(prefix):
            return title[len(prefix) :]
    return ""


def _email_history(learner, order_ids: list, codes: dict) -> list[dict]:
    """
    Every e-mail this learner received (automatic or by hand, from the e-mail log): those of their
    registrations, those sent to their address, their corporate classes'. Tests and staff notices are not
    theirs.
    """
    from apps.notifications.defaults import INTERNAL
    from apps.notifications.models import EmailLog, EmailTemplate

    match = Q(order_id__in=order_ids) | Q(corporate_enrollment__learner=learner)
    if learner.email:
        match |= Q(recipient_email__iexact=learner.email)
    logs = (
        EmailLog.objects.filter(match)
        .exclude(template_code__startswith="test_")
        .exclude(template_code__in=INTERNAL)
        .select_related("sent_by")
        .order_by("-created_at")[:200]
    )
    logs = list(logs)
    names = dict(
        EmailTemplate.objects.filter(code__in={log.template_code for log in logs}).values_list("code", "name")
    )
    out = []
    for log in logs:
        order_code, course = codes.get(log.order_id, ("", ""))
        sender = (log.sent_by.name or log.sent_by.email) if log.sent_by else ""
        out.append(
            {
                "id": f"email-{log.pk}",
                "type": "email_log",
                "title": f"Email: {log.subject}",
                "content": f"Tới {log.recipient_email}" + (f" (CC {', '.join(log.cc)})" if log.cc else ""),
                "actor": sender or "Hệ thống (tự động)",
                "timestamp": log.created_at,
                "order_id": log.order_id,
                "order_code": order_code,
                "course_title": course,
                "email": {
                    "log_id": log.pk,
                    "subject": log.subject,
                    "template_code": log.template_code,
                    "template_name": names.get(log.template_code, ""),
                    "status": log.status,
                    "status_label": log.get_status_display(),
                    "opened_at": log.opened_at,
                    "error": log.error_message,
                    "sent_by": sender,
                },
            }
        )
    return out


def _match_side(learner) -> dict:
    orders = learner.orders.filter(parent__isnull=True).order_by("-created_at")[:5]
    return {
        "id": learner.pk,
        "code": learner.code,
        "full_name": learner.full_name,
        "phone": learner.phone,
        "email": learner.email,
        "birth_date": learner.birth_date,
        "created_at": learner.created_at,
        "registrations": [
            {
                "id": o.pk,
                "order_code": o.order_code,
                "course_title": o.course_title,
                "crm_status": o.crm_status,
            }
            for o in orders
        ],
    }


class LearnerMatchViewSet(mixins.ListModelMixin, viewsets.GenericViewSet):
    """
    Learner records that may be one person (apps.crm.matching), for staff to decide: "same" merges the
    newer record into the older one, "different" dismisses the pair for good.
    """

    permission_classes = [ActionPermission]
    permission_map = {
        "list": ["crm.view_leads"],
        "same": ["crm.assign_pic"],
        "different": ["crm.edit_status"],
    }

    def get_queryset(self):
        from .models import LearnerMatch

        return LearnerMatch.objects.filter(status="open").select_related("learner_a", "learner_b")

    def list(self, request):
        rows = self.get_queryset()[:200]
        return Response(
            [
                {
                    "id": m.pk,
                    "reason": m.reason,
                    "created_at": m.created_at,
                    "a": _match_side(m.learner_a),
                    "b": _match_side(m.learner_b),
                }
                for m in rows
            ]
        )

    def _decide(self, request, pk, same: bool):
        from .learners import decide_match

        match = get_object_or_404(self.get_queryset(), pk=pk)
        audit(
            request,
            "learner.match_same" if same else "learner.match_different",
            match.learner_a,
            other=match.learner_b.code,
        )
        keep = decide_match(match, same=same, user=request.user, request=request)
        return Response({"kept": keep.code if keep else None})

    @action(detail=True, methods=["post"])
    def same(self, request, pk=None):
        return self._decide(request, pk, True)

    @action(detail=True, methods=["post"])
    def different(self, request, pk=None):
        return self._decide(request, pk, False)

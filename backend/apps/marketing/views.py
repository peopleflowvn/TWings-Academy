import json

from django.db.models import Count, Q
from django.utils import timezone
from rest_framework import mixins, status, viewsets
from rest_framework.decorators import action
from rest_framework.parsers import JSONParser, MultiPartParser
from rest_framework.response import Response

from apps.accounts.models import User
from apps.accounts.permissions import ActionPermission
from apps.catalog.models import Course
from apps.core.models import audit
from apps.notifications.layout import wrap
from apps.notifications.resend import ResendError, send_email

from .campaigns import render_campaign_email, resolve_audience, start_campaign
from .importer import _get_or_create_tags, commit_import, preview_import
from .models import (
    AudienceList,
    CampaignClick,
    ContactImportBatch,
    ContactTag,
    EmailCampaign,
    MarketingContact,
    MarketingTemplate,
)
from .serializers import (
    AudienceListSerializer,
    CampaignRecipientSerializer,
    ContactImportBatchSerializer,
    ContactTagSerializer,
    EmailCampaignSerializer,
    MarketingContactSerializer,
    MarketingTemplateSerializer,
)
from .services import promote_contact_to_lead, sync_learners_to_list

MAX_IMPORT_BYTES = 5 * 1024 * 1024  # 5 MB


class AudienceListViewSet(viewsets.ModelViewSet):
    serializer_class = AudienceListSerializer
    permission_classes = [ActionPermission]
    permission_map = {
        "list": ["marketing.view"],
        "retrieve": ["marketing.view"],
        **dict.fromkeys(
            ["create", "update", "partial_update", "destroy", "sync_learners"],
            ["marketing.audience"],
        ),
    }
    pagination_class = None

    def get_queryset(self):
        return AudienceList.objects.annotate(
            contact_count=Count("contacts", distinct=True),
            subscribed_count=Count("contacts", filter=Q(contacts__status="subscribed"), distinct=True),
        )

    def perform_create(self, serializer):
        obj = serializer.save(created_by=self.request.user)
        audit(self.request, "marketing.list_create", obj, name=obj.name)

    @action(detail=True, methods=["post"], url_path="sync-learners")
    def sync_learners(self, request, pk=None):
        target_list = self.get_object()
        scope = str(request.data.get("scope") or "all")
        if scope not in ("all", "unpaid", "enrolled"):
            return Response({"detail": "Phạm vi đồng bộ không hợp lệ."}, status=400)
        tag_names = request.data.get("tags") or []
        if isinstance(tag_names, str):
            tag_names = [t.strip() for t in tag_names.split(",") if t.strip()]
        result = sync_learners_to_list(target_list, scope=scope, tag_names=tag_names)
        audit(request, "marketing.sync_learners", target_list, scope=scope, **result)
        return Response(result)


class ContactTagViewSet(viewsets.ModelViewSet):
    serializer_class = ContactTagSerializer
    permission_classes = [ActionPermission]
    permission_map = {
        "list": ["marketing.view"],
        "retrieve": ["marketing.view"],
        **dict.fromkeys(["create", "update", "partial_update", "destroy"], ["marketing.audience"]),
    }
    pagination_class = None

    def get_queryset(self):
        return ContactTag.objects.annotate(contact_count=Count("contacts", distinct=True))


class ContactImportBatchViewSet(mixins.ListModelMixin, viewsets.GenericViewSet):
    serializer_class = ContactImportBatchSerializer
    permission_classes = [ActionPermission]
    permission_map = {"list": ["marketing.view"]}
    queryset = ContactImportBatch.objects.select_related("target_list", "uploaded_by")


class MarketingContactViewSet(viewsets.ModelViewSet):
    serializer_class = MarketingContactSerializer
    permission_classes = [ActionPermission]
    permission_map = {
        "list": ["marketing.view"],
        "retrieve": ["marketing.view"],
        **dict.fromkeys(
            [
                "create",
                "update",
                "partial_update",
                "destroy",
                "import_preview",
                "import_commit",
                "bulk",
                "promote_to_lead",
            ],
            ["marketing.audience"],
        ),
    }
    search_fields = ["email", "full_name", "phone", "area", "university", "organization"]
    ordering_fields = ["created_at", "engagement_score", "last_clicked_at", "last_sent_at"]

    def get_queryset(self):
        qs = MarketingContact.objects.select_related("learner").prefetch_related("lists", "tags")
        params = self.request.query_params
        if st := params.get("status"):
            qs = qs.filter(status=st)
        if list_id := params.get("list"):
            qs = qs.filter(lists__pk=list_id)
        if tag_id := params.get("tag"):
            qs = qs.filter(tags__pk=tag_id)
        if params.get("has_learner") == "true":
            qs = qs.filter(learner__isnull=False)
        elif params.get("has_learner") == "false":
            qs = qs.filter(learner__isnull=True)
        return qs.distinct()

    def _read_uploaded_file(self, request):
        upload = request.FILES.get("file")
        if upload is None:
            return None, None, Response({"detail": "Chưa chọn file Excel (.xlsx) hoặc CSV."}, status=400)
        if upload.size > MAX_IMPORT_BYTES:
            return None, None, Response({"detail": "File tối đa 5 MB."}, status=400)
        name = upload.name or "import.xlsx"
        if not name.lower().endswith((".xlsx", ".csv")):
            return None, None, Response({"detail": "Chỉ hỗ trợ file .xlsx hoặc .csv."}, status=400)
        return upload.read(), name, None

    def _parse_column_map(self, request) -> dict[str, str]:
        raw = request.data.get("column_map") or request.data.get("columnMap")
        if not raw:
            return {}
        if isinstance(raw, dict):
            return {str(k): str(v) for k, v in raw.items() if v}
        try:
            parsed = json.loads(str(raw))
            return {str(k): str(v) for k, v in parsed.items() if v} if isinstance(parsed, dict) else {}
        except ValueError:
            return {}

    @action(
        detail=False,
        methods=["post"],
        url_path="import-preview",
        parser_classes=[MultiPartParser, JSONParser],
    )
    def import_preview(self, request):
        file_bytes, file_name, err = self._read_uploaded_file(request)
        if err:
            return err
        result = preview_import(file_bytes, file_name, column_map=self._parse_column_map(request))
        return Response(result, status=200 if result.get("ok") else 400)

    @action(
        detail=False,
        methods=["post"],
        url_path="import-commit",
        parser_classes=[MultiPartParser, JSONParser],
    )
    def import_commit(self, request):
        file_bytes, file_name, err = self._read_uploaded_file(request)
        if err:
            return err
        target_list = None
        list_id = request.data.get("target_list_id") or request.data.get("targetListId")
        if list_id:
            target_list = AudienceList.objects.filter(pk=list_id).first()
        else:
            raw_new_list = request.data.get("new_list_name") or request.data.get("newListName") or ""
            new_list_name = str(raw_new_list).strip()
            if new_list_name:
                target_list = AudienceList.objects.create(
                    name=new_list_name[:160],
                    source=str(request.data.get("source") or "Import Excel")[:120],
                    created_by=request.user,
                )

        raw_tags = request.data.get("tags") or ""
        tag_names = (
            raw_tags
            if isinstance(raw_tags, list)
            else [t.strip() for t in str(raw_tags).split(",") if t.strip()]
        )
        update_existing_raw = request.data.get("update_existing", request.data.get("updateExisting", True))
        update_existing = str(update_existing_raw).lower() not in ("false", "0", "no")

        try:
            batch = commit_import(
                file_bytes=file_bytes,
                file_name=file_name,
                uploaded_by=request.user,
                target_list=target_list,
                default_tag_names=tag_names,
                source=str(request.data.get("source") or ""),
                column_map=self._parse_column_map(request),
                update_existing=update_existing,
            )
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=400)

        audit(
            request,
            "marketing.import_contacts",
            batch,
            file_name=file_name,
            created=batch.created_count,
            updated=batch.updated_count,
        )
        return Response(ContactImportBatchSerializer(batch).data, status=201)

    @action(detail=False, methods=["post"], url_path="bulk")
    def bulk(self, request):
        ids = request.data.get("contact_ids") or []
        op = str(request.data.get("action") or "")
        if not ids:
            return Response({"detail": "Chưa chọn liên hệ nào."}, status=400)
        contacts = list(MarketingContact.objects.filter(pk__in=ids))
        if not contacts:
            return Response({"detail": "Không tìm thấy liên hệ phù hợp."}, status=404)

        if op == "add_tags":
            names = request.data.get("tags") or []
            tags = _get_or_create_tags(names if isinstance(names, list) else [str(names)])
            for c in contacts:
                c.tags.add(*tags)
        elif op == "add_to_list":
            target_list = AudienceList.objects.filter(pk=request.data.get("list_id")).first()
            if not target_list:
                return Response({"detail": "Danh sách không tồn tại."}, status=400)
            for c in contacts:
                c.lists.add(target_list)
        elif op == "unsubscribe":
            MarketingContact.objects.filter(pk__in=[c.pk for c in contacts]).update(
                status="unsubscribed",
                unsubscribed_at=timezone.now(),
                unsubscribe_reason="Cập nhật thủ công bởi nhân viên",
            )
        elif op == "resubscribe":
            MarketingContact.objects.filter(pk__in=[c.pk for c in contacts]).update(
                status="subscribed",
                unsubscribed_at=None,
                unsubscribe_reason="",
            )
        else:
            return Response({"detail": "Thao tác không hợp lệ."}, status=400)

        audit(request, "marketing.contacts_bulk", op=op, count=len(contacts))
        return Response({"updated": len(contacts)})

    @action(detail=True, methods=["post"], url_path="promote-to-lead")
    def promote_to_lead(self, request, pk=None):
        contact = self.get_object()
        course = None
        if cid := request.data.get("course_id"):
            course = Course.objects.filter(pk=cid).first()
        owner = request.user
        if oid := request.data.get("owner_id"):
            owner = User.objects.filter(pk=oid, is_staff=True).first() or request.user
        note = str(request.data.get("note") or "").strip()
        order = promote_contact_to_lead(contact, course=course, owner=owner, actor=request.user, note=note)
        audit(
            request,
            "marketing.promote_to_lead",
            contact,
            order_id=str(order.pk),
            order_code=order.order_code,
        )
        return Response(
            {"order_id": str(order.pk), "order_code": order.order_code, "status": order.crm_status},
            status=status.HTTP_201_CREATED,
        )


class MarketingTemplateViewSet(viewsets.ModelViewSet):
    serializer_class = MarketingTemplateSerializer
    permission_classes = [ActionPermission]
    permission_map = {
        "list": ["marketing.view"],
        "retrieve": ["marketing.view"],
        "preview": ["marketing.view", "marketing.campaign_edit"],
        **dict.fromkeys(
            ["create", "update", "partial_update", "destroy", "duplicate", "create_campaign"],
            ["marketing.campaign_edit"],
        ),
    }
    pagination_class = None
    queryset = MarketingTemplate.objects.all()

    def perform_create(self, serializer):
        obj = serializer.save(created_by=self.request.user)
        audit(self.request, "marketing.template_create", obj, name=obj.name)

    def perform_destroy(self, instance):
        if instance.is_builtin:
            from rest_framework.exceptions import ValidationError

            raise ValidationError(
                {"detail": "Mẫu chuẩn của hệ thống không xóa được; bạn có thể sửa hoặc nhân bản mẫu mới."}
            )
        instance.delete()

    @action(detail=True, methods=["post"])
    def preview(self, request, pk=None):
        tpl = self.get_object()
        fake = EmailCampaign(
            name=tpl.name,
            subject=tpl.subject,
            preview_text=tpl.preview_text,
            html_body=tpl.html_body,
            brand=tpl.brand,
        )
        from apps.notifications import config as email_config
        from apps.notifications.engine import interpolate

        site_base = email_config.site_url().rstrip("/")
        ctx = {
            **email_config.global_context(tpl.brand),
            "full_name": "Nguyễn Văn An",
            "first_name": "An",
            "email": "hocvien@example.com",
            "area": "Hà Nội",
            "university": "ĐH Kinh tế Quốc dân",
            "organization": "",
            "unsubscribe_url": f"{site_base}/api/v1/public/marketing/unsubscribe/preview/",
            "courses": (
                '<div style="padding:14px;border:1px dashed #94A3B8;border-radius:10px;'
                'color:#475569;font-size:12px;">'
                "[Danh sách thẻ khóa học sẽ tự động hiển thị tại đây khi chọn khóa học trong chiến dịch]"
                "</div>"
            ),
        }
        subj = interpolate(fake.subject or tpl.name, ctx)[:300]
        body = interpolate(fake.html_body or "", ctx)
        return Response({"subject": subj, "html": wrap(body, tpl.brand, signature=True)})

    @action(detail=True, methods=["post"])
    def duplicate(self, request, pk=None):
        tpl = self.get_object()
        copy = MarketingTemplate.objects.create(
            name=f"{tpl.name} (Bản sao)"[:200],
            category=tpl.category,
            description=tpl.description,
            subject=tpl.subject,
            preview_text=tpl.preview_text,
            html_body=tpl.html_body,
            brand=tpl.brand,
            is_builtin=False,
            created_by=self.request.user,
        )
        return Response(self.get_serializer(copy).data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=["post"], url_path="create-campaign")
    def create_campaign(self, request, pk=None):
        tpl = self.get_object()
        name = str(request.data.get("name") or f"{tpl.name} – {timezone.localdate():%d/%m/%Y}").strip()[:200]
        camp = EmailCampaign.objects.create(
            name=name,
            template=tpl,
            subject=tpl.subject,
            preview_text=tpl.preview_text,
            html_body=tpl.html_body,
            brand=tpl.brand,
            created_by=self.request.user,
        )
        audit(request, "marketing.campaign_from_template", camp, template=tpl.slug)
        return Response(EmailCampaignSerializer(camp).data, status=status.HTTP_201_CREATED)


class EmailCampaignViewSet(viewsets.ModelViewSet):
    serializer_class = EmailCampaignSerializer
    permission_classes = [ActionPermission]
    permission_map = {
        "list": ["marketing.view"],
        "retrieve": ["marketing.view"],
        "report": ["marketing.view"],
        "preview": ["marketing.view", "marketing.campaign_edit"],
        "create": ["marketing.campaign_edit"],
        "update": ["marketing.campaign_edit"],
        "partial_update": ["marketing.campaign_edit"],
        "destroy": ["marketing.campaign_edit"],
        "test_send": ["marketing.campaign_edit"],
        "send_now": ["marketing.campaign_send"],
        "pause": ["marketing.campaign_send"],
        "cancel": ["marketing.campaign_send"],
    }
    queryset = EmailCampaign.objects.prefetch_related(
        "target_lists", "target_tags", "exclude_lists", "exclude_tags", "featured_courses"
    )

    def perform_create(self, serializer):
        obj = serializer.save(created_by=self.request.user)
        audit(self.request, "marketing.campaign_create", obj, name=obj.name)

    def perform_update(self, serializer):
        if serializer.instance.status not in ("draft", "scheduled", "paused"):
            from rest_framework.exceptions import ValidationError

            raise ValidationError(
                {"detail": "Chỉ sửa được chiến dịch ở trạng thái Bản nháp, Đã lên lịch hoặc Tạm dừng."}
            )
        serializer.save()

    @action(detail=True, methods=["post"])
    def preview(self, request, pk=None):
        campaign = self.get_object()
        subject, body, _ = render_campaign_email(campaign, track_links=False)
        return Response(
            {
                "subject": subject,
                "html": wrap(body, campaign.brand, signature=True),
                "estimated_recipients": resolve_audience(campaign).count(),
            }
        )

    @action(detail=True, methods=["post"], url_path="test-send")
    def test_send(self, request, pk=None):
        campaign = self.get_object()
        to_email = str(request.data.get("to") or "").strip()
        if not to_email or "@" not in to_email:
            return Response({"detail": "Vui lòng nhập địa chỉ email nhận thư thử hợp lệ."}, status=400)
        subject, body, unsub_url = render_campaign_email(campaign, track_links=False)
        test_subject = f"[TEST] {subject}" if not subject.startswith("[TEST]") else subject
        try:
            msg_id = send_email(
                to=to_email,
                subject=test_subject,
                html=body,
                idempotency_key=f"camp-test-{campaign.pk}-{int(timezone.now().timestamp())}",
                brand=campaign.brand,
                kind="learner",
                headers={"List-Unsubscribe": f"<{unsub_url}>"},
            )
        except ResendError as exc:
            return Response({"detail": f"Gửi thử thất bại: {exc}"}, status=502)
        return Response({"status": "sent" if msg_id else "simulated", "message_id": msg_id})

    @action(detail=True, methods=["post"], url_path="send")
    def send_now(self, request, pk=None):
        campaign = self.get_object()
        try:
            campaign = start_campaign(campaign, sent_by=request.user)
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=400)
        audit(
            request,
            "marketing.campaign_send",
            campaign,
            total_recipients=campaign.total_recipients,
        )
        return Response(self.get_serializer(campaign).data)

    @action(detail=True, methods=["post"])
    def pause(self, request, pk=None):
        campaign = self.get_object()
        if campaign.status != "sending":
            return Response({"detail": "Chỉ tạm dừng được chiến dịch đang gửi."}, status=400)
        campaign.status = "paused"
        campaign.save(update_fields=["status", "updated_at"])
        audit(request, "marketing.campaign_pause", campaign)
        return Response(self.get_serializer(campaign).data)

    @action(detail=True, methods=["post"])
    def cancel(self, request, pk=None):
        campaign = self.get_object()
        if campaign.status not in ("draft", "scheduled", "sending", "paused"):
            return Response({"detail": "Chiến dịch đã kết thúc."}, status=400)
        campaign.status = "cancelled"
        campaign.save(update_fields=["status", "updated_at"])
        audit(request, "marketing.campaign_cancel", campaign)
        return Response(self.get_serializer(campaign).data)

    @action(detail=True, methods=["get"])
    def report(self, request, pk=None):
        campaign = self.get_object()
        by_status = dict(
            campaign.recipients.values_list("status").annotate(n=Count("id")).values_list("status", "n")
        )
        top_links = list(
            CampaignClick.objects.filter(campaign=campaign)
            .values("url")
            .annotate(clicks=Count("id"))
            .order_by("-clicks")[:15]
        )
        recent = CampaignRecipientSerializer(
            campaign.recipients.order_by("-clicked_at", "-sent_at")[:50], many=True
        ).data
        return Response(
            {
                "campaign": self.get_serializer(campaign).data,
                "by_status": by_status,
                "top_links": top_links,
                "recent_recipients": recent,
            }
        )

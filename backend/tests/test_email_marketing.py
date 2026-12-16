"""Tests for Email Marketing campaigns, CRM Audience Pool, Excel/CSV import, and tracking."""

import io
from urllib.parse import parse_qs, urlparse

import openpyxl
import pytest
from django.core.files.uploadedfile import SimpleUploadedFile

from apps.catalog.models import Course
from apps.crm import stages
from apps.crm.models import Learner, Order
from apps.marketing.models import AudienceList, CampaignRecipient, ContactTag, EmailCampaign, MarketingContact
from apps.notifications import resend
from tests.conftest import Role

pytestmark = pytest.mark.django_db


def _make_xlsx(rows: list[list[str]]) -> bytes:
    wb = openpyxl.Workbook()
    ws = wb.active
    for row in rows:
        ws.append(row)
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def test_import_xlsx_preview_and_commit_dedups_and_links_learner(staff_client):
    learner = Learner.objects.create(full_name="Nguyễn Văn Cũ", email="old@example.vn", phone="0912345678")
    # Pre-existing unsubscribed contact must stay unsubscribed on re-import
    opted_out = MarketingContact.objects.create(
        email="out@example.vn", full_name="Đã Hủy", status="unsubscribed"
    )

    xlsx_bytes = _make_xlsx(
        [
            ["Họ và tên", "Email", "SĐT", "Khu vực", "Trường", "Tag"],
            ["Trần Minh An", "an@example.vn", "0901112222", "Hà Nội", "ĐH KTQD", "sv-nam-4"],
            ["Trần Minh An (trùng)", "AN@example.vn", "0901112222", "Hà Nội", "ĐH KTQD", ""],
            ["Nguyễn Văn Cũ", "old@example.vn", "", "TP.HCM", "", ""],
            ["Đã Hủy", "out@example.vn", "", "", "", ""],
            ["Sai Email", "not-an-email", "", "", "", ""],
        ]
    )

    sales = staff_client(Role.SALES_CRM)
    upload1 = SimpleUploadedFile("prospects.xlsx", xlsx_bytes)
    prev = sales.post(
        "/api/v1/staff/marketing/contacts/import-preview/",
        {"file": upload1},
        format="multipart",
    )
    assert prev.status_code == 200, prev.content
    pdata = prev.json()
    assert pdata["ok"] is True
    assert pdata["totalRows"] == 5
    assert pdata["validCount"] == 3
    assert pdata["newCount"] == 2
    assert pdata["existingCount"] == 1
    assert pdata["suppressedCount"] == 1
    assert pdata["duplicateInFile"] == 1
    assert pdata["invalidCount"] == 1

    upload2 = SimpleUploadedFile("prospects.xlsx", xlsx_bytes)
    commit = sales.post(
        "/api/v1/staff/marketing/contacts/import-commit/",
        {"file": upload2, "newListName": "Hội thảo Banking 2026", "tags": "banking, ha-noi"},
        format="multipart",
    )
    assert commit.status_code == 201, commit.content
    cdata = commit.json()
    assert cdata["createdCount"] == 2
    assert cdata["updatedCount"] == 1
    assert cdata["invalidCount"] == 1
    assert cdata["targetListName"] == "Hội thảo Banking 2026"

    an = MarketingContact.objects.get(email="an@example.vn")
    assert an.area == "Hà Nội" and an.university == "ĐH KTQD"
    assert {"banking", "ha-noi", "sv-nam-4"} <= set(an.tags.values_list("name", flat=True))

    old = MarketingContact.objects.get(email="old@example.vn")
    assert old.learner_id == learner.pk

    opted_out.refresh_from_db()
    assert opted_out.status == "unsubscribed"


def test_promote_contact_to_crm_lead_and_sync_learners(staff_client):
    course = Course.objects.create(
        title="Chuyên viên QHKH Cá nhân RB", slug="rb-pro", status="published", price=4500000
    )
    contact = MarketingContact.objects.create(
        email="lead@example.vn", full_name="Lê Tiềm Năng", phone="0988777666", source="Hội thảo ĐH"
    )
    sales = staff_client(Role.SALES_CRM)

    res = sales.post(
        f"/api/v1/staff/marketing/contacts/{contact.pk}/promote-to-lead/",
        {"courseId": str(course.pk), "note": "Click link khóa RB 2 lần"},
        format="json",
    )
    assert res.status_code == 201, res.content
    order = Order.objects.get(pk=res.json()["orderId"])
    assert order.crm_status == stages.POTENTIAL
    assert order.customer_email == "lead@example.vn"
    assert order.course_id == course.pk
    assert order.attribution["marketing_contact_id"] == str(contact.pk)
    assert contact.tags.filter(name="Đã chuyển Lead").exists()

    # Sync unpaid learners into an AudienceList
    aud_list = AudienceList.objects.create(name="Remarketing chưa mua")
    sync_res = sales.post(
        f"/api/v1/staff/marketing/lists/{aud_list.pk}/sync-learners/",
        {"scope": "unpaid"},
        format="json",
    )
    assert sync_res.status_code == 200
    assert aud_list.contacts.filter(email="lead@example.vn").exists()


def test_campaign_send_click_tracking_utm_and_one_click_unsubscribe(
    staff_client, client, settings, monkeypatch
):
    settings.RESEND_API_KEY = "re_test_marketing"
    settings.TASKS_QUEUE = "immediate"

    sent_payloads = []

    class Ok:
        status_code = 200

        @staticmethod
        def json():
            return {"id": f"m-{len(sent_payloads)}"}

    monkeypatch.setattr(resend.requests, "post", lambda url, json, **kw: sent_payloads.append(json) or Ok())

    course = Course.objects.create(
        title="Nghiệp vụ Tín dụng Thực chiến", slug="tin-dung-thuc-chien", status="published", price=3900000
    )
    aud_list = AudienceList.objects.create(name="Data SV Tài chính")
    tag_vip = ContactTag.objects.create(name="VIP")

    c_ok = MarketingContact.objects.create(
        email="prospect@example.vn", full_name="Phạm Minh Anh", area="Hà Nội"
    )
    c_ok.lists.add(aud_list)

    c_unsub = MarketingContact.objects.create(
        email="unsub@example.vn", full_name="Đã Hủy", status="unsubscribed"
    )
    c_unsub.lists.add(aud_list)

    c_enrolled = MarketingContact.objects.create(email="already@example.vn", full_name="Đã Mua")
    c_enrolled.lists.add(aud_list)
    Order.objects.create(
        course=course,
        course_title=course.title,
        customer_name="Đã Mua",
        customer_email="already@example.vn",
        crm_status=stages.PAID,
        status="paid",
    )

    # Sales can create campaign, but cannot send (needs marketing.campaign_send)
    sales = staff_client(Role.SALES_CRM)
    create_res = sales.post(
        "/api/v1/staff/marketing/campaigns/",
        {
            "name": "Quảng bá Tín dụng T12",
            "subject": "Chào {{first_name}}, mở lớp Tín dụng mới",
            "htmlBody": "<p>Xin chào {{full_name}} tại {{area}}</p>{{courses}}",
            "targetListIds": [str(aud_list.pk)],
            "targetTagIds": [str(tag_vip.pk)],
            "featuredCourseIds": [str(course.pk)],
            "excludeEnrolledFeatured": True,
        },
        format="json",
    )
    assert create_res.status_code == 201, create_res.content
    camp_id = create_res.json()["id"]
    assert create_res.json()["estimatedRecipients"] == 1  # excludes c_unsub and c_enrolled

    assert sales.post(f"/api/v1/staff/marketing/campaigns/{camp_id}/send/").status_code == 403

    # Super Admin sends campaign
    admin = staff_client(Role.SUPER_ADMIN)
    send_res = admin.post(f"/api/v1/staff/marketing/campaigns/{camp_id}/send/")
    assert send_res.status_code == 200, send_res.content
    assert send_res.json()["status"] == "sent"
    assert send_res.json()["sentCount"] == 1
    assert len(sent_payloads) == 1

    payload = sent_payloads[0]
    assert payload["to"] == ["prospect@example.vn"]
    assert "Anh" in payload["subject"]
    assert "Nghiệp vụ Tín dụng Thực chiến" in payload["html"]
    assert "List-Unsubscribe" in payload["headers"]
    assert payload["headers"]["List-Unsubscribe-Post"] == "List-Unsubscribe=One-Click"

    # Click tracking rejects unsigned/tampered links (prevents open redirect)
    rec = CampaignRecipient.objects.get(campaign_id=camp_id, contact=c_ok)
    target_url = "https://twings.edu.vn/khoa-hoc/tin-dung-thuc-chien"
    assert (
        client.get(f"/api/v1/public/marketing/c/{rec.token}/", {"u": "https://evil.example"}).status_code
        == 400
    )
    assert (
        client.get(
            f"/api/v1/public/marketing/c/{rec.token}/",
            {"u": target_url, "sig": "tampered"},
        ).status_code
        == 400
    )

    from apps.marketing.campaigns import sign_click_url

    sig = sign_click_url(rec.token, target_url)
    click_res = client.get(
        f"/api/v1/public/marketing/c/{rec.token}/",
        {"u": target_url, "sig": sig},
    )
    assert click_res.status_code == 302
    loc = urlparse(click_res["Location"])
    qs = parse_qs(loc.query)
    assert qs["utm_source"] == ["email"]
    assert qs["utm_medium"] == ["campaign"]
    assert qs["utm_campaign"] == [EmailCampaign.objects.get(pk=camp_id).slug]

    c_ok.refresh_from_db()
    assert c_ok.click_count == 1
    assert c_ok.engagement_score == 5

    # One-click POST unsubscribe marks contact unsubscribed
    unsub_res = client.post(f"/api/v1/public/marketing/unsubscribe/{rec.token}/")
    assert unsub_res.status_code == 200
    c_ok.refresh_from_db()
    assert c_ok.status == "unsubscribed"
    assert EmailCampaign.objects.get(pk=camp_id).unsubscribe_count == 1

    # Report endpoint returns top links and stats
    rep = admin.get(f"/api/v1/staff/marketing/campaigns/{camp_id}/report/")
    assert rep.status_code == 200
    assert rep.json()["topLinks"][0]["clicks"] == 1


def test_seeded_marketing_templates_and_msb_khoa_09_campaign(staff_client):
    sales = staff_client(Role.SALES_CRM)

    tpls_res = sales.get("/api/v1/staff/marketing/templates/")
    assert tpls_res.status_code == 200
    tpls = tpls_res.json()
    slugs = {t["slug"] for t in tpls}
    assert "tuyen-sinh-thuc-tap-msb-khoa-09" in slugs
    assert len(tpls) >= 4

    msb_tpl = next(t for t in tpls if t["slug"] == "tuyen-sinh-thuc-tap-msb-khoa-09")
    assert "5.000.000" in msb_tpl["htmlBody"]
    assert "header-tuyen-sinh-msb.jpg" in msb_tpl["htmlBody"]
    assert "footer-twings-contact.jpg" in msb_tpl["htmlBody"]
    assert "ĐĂNG KÝ NGAY" in msb_tpl["htmlBody"]
    assert "GIỚI THIỆU NGAY" in msb_tpl["htmlBody"]
    assert "@media only screen" in msb_tpl["htmlBody"]
    assert "<!--[if mso]>" in msb_tpl["htmlBody"]

    # Built-in template cannot be deleted, but can be duplicated & cloned into a campaign
    assert sales.delete(f"/api/v1/staff/marketing/templates/{msb_tpl['id']}/").status_code == 400

    dup = sales.post(f"/api/v1/staff/marketing/templates/{msb_tpl['id']}/duplicate/")
    assert dup.status_code == 201
    assert dup.json()["isBuiltin"] is False

    clone = sales.post(
        f"/api/v1/staff/marketing/templates/{msb_tpl['id']}/create-campaign/",
        {"name": "Đợt gửi 2 Khóa 09"},
        format="json",
    )
    assert clone.status_code == 201
    assert clone.json()["template"] == msb_tpl["id"]

    # Seeded MSB Khóa 09 draft campaign exists and previews with unsubscribe footer inside </body>
    camp = EmailCampaign.objects.get(slug="tuyen-sinh-khoa-09-thuc-tap-msb")
    prev = sales.post(f"/api/v1/staff/marketing/campaigns/{camp.pk}/preview/")
    assert prev.status_code == 200
    html = prev.json()["html"]
    assert "hủy đăng ký tại đây" in html
    assert html.index("hủy đăng ký tại đây") < html.lower().index("</body>")

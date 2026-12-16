"""Public endpoints for 1-click Unsubscribe (RFC 8058) and Click/UTM tracking."""

from urllib.parse import urlparse

from django.db.models import F
from django.http import HttpResponse, HttpResponseBadRequest, HttpResponseRedirect
from django.utils import timezone
from django.utils.html import escape
from django.views.decorators.csrf import csrf_exempt
from django.views.decorators.http import require_GET, require_http_methods

from .campaigns import append_utm, verify_click_signature
from .models import CampaignClick, CampaignRecipient, EmailCampaign, MarketingContact


def _perform_unsubscribe(token: str) -> CampaignRecipient | None:
    rec = CampaignRecipient.objects.select_related("contact", "campaign").filter(token=token).first()
    if rec is None:
        return None
    now = timezone.now()
    if rec.unsubscribed_at is None:
        rec.unsubscribed_at = now
        rec.save(update_fields=["unsubscribed_at", "updated_at"])
        EmailCampaign.objects.filter(pk=rec.campaign_id).update(unsubscribe_count=F("unsubscribe_count") + 1)
    if rec.contact.status != "unsubscribed":
        MarketingContact.objects.filter(pk=rec.contact_id).update(
            status="unsubscribed",
            unsubscribed_at=now,
            unsubscribe_reason=f"Hủy qua chiến dịch: {rec.campaign.name}"[:300],
        )
    return rec


@csrf_exempt
@require_http_methods(["GET", "POST"])
def unsubscribe_view(request, token: str):
    """
    RFC 8058 One-Click Unsubscribe (POST) and browser confirmation page (GET).
    Marks the contact as unsubscribed immediately without requiring login.
    """
    rec = _perform_unsubscribe(token)
    if request.method == "POST":
        return HttpResponse("Unsubscribed", status=200, content_type="text/plain; charset=utf-8")

    email_display = escape(rec.email) if rec else ""
    body = (
        "<!doctype html><html lang='vi'><head><meta charset='utf-8'>"
        "<meta name='viewport' content='width=device-width,initial-scale=1'>"
        "<title>Đã hủy đăng ký nhận tin | TWings Academy</title>"
        "<style>body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;"
        "background:#F8FAFC;color:#0F172A;margin:0;padding:48px 16px;}"
        ".card{max-width:480px;margin:0 auto;background:#fff;border:1px solid #E2E8F0;"
        "border-radius:16px;padding:32px;text-align:center;}"
        "h1{font-size:20px;margin:0 0 12px;}p{font-size:14px;color:#475569;line-height:1.6;}</style>"
        "</head><body><div class='card'>"
        "<h1>Đã hủy đăng ký nhận email quảng cáo</h1>"
        + (
            f"<p>Địa chỉ <strong>{email_display}</strong> đã được gỡ khỏi danh sách nhận tin "
            "giới thiệu khóa học của TWings Academy.</p>"
            if rec
            else "<p>Liên kết hủy đăng ký đã được xử lý hoặc không còn hiệu lực.</p>"
        )
        + "<p style='font-size:12px;color:#94A3B8;'>Các email giao dịch (mã đăng nhập, hóa đơn, lịch học "
        "nếu bạn đang là học viên) vẫn được gửi bình thường.</p>"
        "</div></body></html>"
    )
    return HttpResponse(body, status=200, content_type="text/html; charset=utf-8")


@require_GET
def click_redirect_view(request, token: str):
    """Verify HMAC signature (prevents open redirect), record click + UTM, and redirect."""
    target = (request.GET.get("u") or "").strip()
    sig = (request.GET.get("sig") or "").strip()
    parsed = urlparse(target)
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        return HttpResponseBadRequest("Invalid destination URL")
    if not verify_click_signature(token, target, sig):
        return HttpResponseBadRequest("Invalid or expired tracking link")

    rec = CampaignRecipient.objects.select_related("contact", "campaign").filter(token=token).first()
    if rec is not None:
        now = timezone.now()
        first_click = rec.clicked_at is None
        CampaignClick.objects.create(campaign=rec.campaign, recipient=rec, url=target[:1000])
        CampaignRecipient.objects.filter(pk=rec.pk).update(
            status="clicked",
            clicked_at=rec.clicked_at or now,
            click_count=F("click_count") + 1,
        )
        if first_click:
            EmailCampaign.objects.filter(pk=rec.campaign_id).update(click_count=F("click_count") + 1)
        MarketingContact.objects.filter(pk=rec.contact_id).update(
            last_clicked_at=now,
            click_count=F("click_count") + 1,
            engagement_score=F("engagement_score") + 5,
        )
        target = append_utm(target, rec.campaign.slug)

    return HttpResponseRedirect(target)

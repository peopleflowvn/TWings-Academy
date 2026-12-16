"""Email Marketing campaign audience resolution, rendering, click/UTM tracking, and delivery."""

from __future__ import annotations

import hashlib
import hmac
import logging
import re
import time
from urllib.parse import parse_qsl, quote, urlencode, urlparse, urlunparse

from django.conf import settings
from django.db import transaction
from django.db.models import F, Q
from django.utils import timezone
from django.utils.html import escape

from apps.catalog.models import Cohort
from apps.crm import stages
from apps.crm.matching import email_key
from apps.crm.models import Order
from apps.notifications import config as email_config
from apps.notifications.engine import interpolate
from apps.notifications.models import EmailLog
from apps.notifications.resend import ResendError, send_email

from .models import CampaignRecipient, EmailCampaign, MarketingContact

logger = logging.getLogger(__name__)

HREF_RE = re.compile(r"""(<a\b[^>]*?\bhref=)(["'])(https?://[^"']+)\2""", re.IGNORECASE)


def _vnd(amount: int) -> str:
    return f"{int(amount):,}đ".replace(",", ".")


def append_utm(url: str, campaign_slug: str) -> str:
    """Append utm_source=email, utm_medium=campaign, utm_campaign=<slug> if not already present."""
    parsed = urlparse(url)
    if parsed.scheme not in ("http", "https"):
        return url
    params = dict(parse_qsl(parsed.query, keep_blank_values=True))
    params.setdefault("utm_source", "email")
    params.setdefault("utm_medium", "campaign")
    params.setdefault("utm_campaign", campaign_slug or "email-marketing")
    return urlunparse(parsed._replace(query=urlencode(params)))


def unsubscribe_url_for(token: str) -> str:
    base = email_config.site_url().rstrip("/")
    return f"{base}/api/v1/public/marketing/unsubscribe/{token}/"


def sign_click_url(token: str, target_url: str) -> str:
    """HMAC-SHA256 signature binding a recipient token to a specific destination URL."""
    key = settings.SECRET_KEY.encode("utf-8")
    msg = f"mkt-click:{token}:{target_url}".encode()
    return hmac.new(key, msg, hashlib.sha256).hexdigest()[:24]


def verify_click_signature(token: str, target_url: str, sig: str) -> bool:
    if not (token and target_url and sig):
        return False
    expected = sign_click_url(token, target_url)
    return hmac.compare_digest(expected, sig)


def click_url_for(token: str, target_url: str) -> str:
    base = email_config.site_url().rstrip("/")
    sig = sign_click_url(token, target_url)
    return f"{base}/api/v1/public/marketing/c/{token}/?u={quote(target_url, safe='')}&sig={sig}"


def resolve_audience(campaign: EmailCampaign):
    """Return QuerySet of subscribed MarketingContacts matching campaign targeting & exclusions."""
    target_list_ids = list(campaign.target_lists.values_list("pk", flat=True))
    target_tag_ids = list(campaign.target_tags.values_list("pk", flat=True))
    if not target_list_ids and not target_tag_ids:
        return MarketingContact.objects.none()

    q = Q()
    if target_list_ids:
        q |= Q(lists__pk__in=target_list_ids)
    if target_tag_ids:
        q |= Q(tags__pk__in=target_tag_ids)

    qs = MarketingContact.objects.filter(status="subscribed").filter(q).distinct()

    exclude_list_ids = list(campaign.exclude_lists.values_list("pk", flat=True))
    exclude_tag_ids = list(campaign.exclude_tags.values_list("pk", flat=True))
    if exclude_list_ids:
        qs = qs.exclude(lists__pk__in=exclude_list_ids)
    if exclude_tag_ids:
        qs = qs.exclude(tags__pk__in=exclude_tag_ids)

    if campaign.exclude_enrolled_featured:
        course_ids = list(campaign.featured_courses.values_list("pk", flat=True))
        if course_ids:
            enrolled_emails = {
                email_key(e)
                for e in Order.objects.filter(course_id__in=course_ids, crm_status__in=stages.ENROLLED)
                .exclude(customer_email="")
                .values_list("customer_email", flat=True)
            }
            if enrolled_emails:
                qs = qs.exclude(email_index__in=enrolled_emails)

    return qs


def render_course_cards(courses, site_url: str) -> str:
    """Render email-safe promotional cards for featured Catalog courses."""
    courses = list(courses)
    if not courses:
        return ""
    today = timezone.localdate()
    next_cohorts = {}
    for cohort in (
        Cohort.objects.filter(course__in=courses, start_date__gte=today)
        .exclude(status="cancelled")
        .order_by("start_date")
    ):
        next_cohorts.setdefault(cohort.course_id, cohort)

    cards = []
    for c in courses:
        course_url = f"{site_url.rstrip('/')}/khoa-hoc/{c.slug}"
        cohort = next_cohorts.get(c.pk)
        start_html = (
            f'<div style="font-size:12px;color:#0F766E;font-weight:700;margin-top:4px;">'
            f"Khai giảng gần nhất: {cohort.start_date.strftime('%d/%m/%Y')}</div>"
            if cohort and cohort.start_date
            else ""
        )
        price_val = getattr(c, "price", 0) or 0
        price_html = (
            f'<div style="font-size:14px;font-weight:800;color:#0056D2;margin-top:6px;">'
            f"Học phí: {_vnd(price_val)}</div>"
            if price_val > 0
            else ""
        )
        summary = escape((getattr(c, "summary", "") or getattr(c, "short_description", "") or "")[:180])
        summary_html = (
            f'<div style="font-size:13px;color:#475569;margin-top:6px;line-height:1.5;">{summary}</div>'
            if summary
            else ""
        )
        cards.append(
            f'<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" '
            f'style="margin:14px 0;border:1px solid #E2E8F0;border-radius:12px;background:#F8FAFC;">'
            f'<tr><td style="padding:16px 18px;">'
            f'<div style="font-size:15px;font-weight:800;color:#0F172A;line-height:1.4;">'
            f"{escape(c.title)}</div>"
            f"{summary_html}"
            f"{start_html}{price_html}"
            f'<div style="margin-top:12px;">'
            f'<a href="{escape(course_url)}" style="display:inline-block;padding:9px 18px;'
            f"background:#0056D2;color:#FFFFFF;text-decoration:none;border-radius:8px;"
            f'font-size:13px;font-weight:700;">Xem chi tiết &amp; Đăng ký &rarr;</a>'
            f"</div></td></tr></table>"
        )
    return "\n".join(cards)


def _rewrite_links(html: str, token: str, unsubscribe_url: str) -> str:
    def _replace(match):
        prefix, quote_char, url = match.group(1), match.group(2), match.group(3)
        if url == unsubscribe_url or "/public/marketing/unsubscribe/" in url:
            return match.group(0)
        tracked = click_url_for(token, url)
        return f"{prefix}{quote_char}{escape(tracked)}{quote_char}"

    return HREF_RE.sub(_replace, html)


def render_campaign_email(
    campaign: EmailCampaign,
    *,
    contact: MarketingContact | None = None,
    recipient: CampaignRecipient | None = None,
    track_links: bool = True,
) -> tuple[str, str, str]:
    """Render (subject, html_body, unsubscribe_url) for a campaign and optional recipient."""
    site = email_config.site_url()
    token = recipient.token if recipient else "preview-token"
    unsub_url = unsubscribe_url_for(token)

    full_name = (contact.full_name if contact else "Nguyễn Văn An") or "Anh/Chị"
    first_name = full_name.strip().split()[-1] if full_name.strip() else "Anh/Chị"
    courses_html = render_course_cards(campaign.featured_courses.all(), site)

    context = {
        **email_config.global_context(campaign.brand),
        "full_name": escape(full_name),
        "first_name": escape(first_name),
        "email": escape(contact.email if contact else "hocvien@example.com"),
        "area": escape((contact.area if contact else "Hà Nội") or ""),
        "university": escape((contact.university if contact else "") or ""),
        "organization": escape((contact.organization if contact else "") or ""),
        "unsubscribe_url": unsub_url,
        "courses": courses_html,
    }

    subject = interpolate(campaign.subject or campaign.name, context)[:300]
    raw_body = campaign.html_body or ""
    body = interpolate(raw_body, context)

    # Append featured course cards automatically if the author selected courses without {{courses}}.
    if courses_html and "{{courses}}" not in raw_body:
        body = f"{body}\n{courses_html}"

    if track_links and recipient is not None:
        body = _rewrite_links(body, recipient.token, unsub_url)

    # Mandatory marketing footer with 1-click unsubscribe link.
    unsub_footer = (
        '<div style="max-width:660px;margin:14px auto 0 auto;padding:12px 18px;'
        'font-size:11px;color:#64748B;line-height:1.5;text-align:center;">'
        "Bạn nhận được email giới thiệu khóa học này từ danh sách quan tâm của TWings Academy. "
        "Nếu không muốn nhận thêm tin khuyến mãi, bạn có thể "
        f'<a href="{escape(unsub_url)}" style="color:#475569;text-decoration:underline;">'
        "hủy đăng ký tại đây</a>."
        "</div>"
    )
    if unsub_url not in body:
        if re.search(r"</body>", body, re.IGNORECASE):
            body = re.sub(r"</body>", f"{unsub_footer}\n</body>", body, count=1, flags=re.IGNORECASE)
        else:
            body = f"{body}\n{unsub_footer}"

    if campaign.preview_text:
        # Zero-width padding stops Gmail/Outlook from pulling footer text into the inbox preview line.
        pad = "&zwnj;&nbsp;" * 40
        preheader = (
            '<div style="display:none;font-size:1px;line-height:1px;max-height:0;max-width:0;'
            f'opacity:0;overflow:hidden;mso-hide:all;">{escape(campaign.preview_text)}{pad}</div>'
        )
        if re.search(r"<body\b[^>]*>", body, re.IGNORECASE):
            body = re.sub(
                r"(<body\b[^>]*>)",
                lambda m: f"{m.group(1)}\n{preheader}",
                body,
                count=1,
                flags=re.IGNORECASE,
            )
        else:
            body = f"{preheader}\n{body}"

    return subject, body, unsub_url


def start_campaign(campaign: EmailCampaign, *, sent_by=None, sync: bool = False) -> EmailCampaign:
    """Snapshot recipients and begin sending the campaign (background task or synchronous)."""
    if campaign.status not in ("draft", "scheduled", "paused"):
        raise ValueError("Chỉ có thể gửi chiến dịch ở trạng thái Bản nháp, Đã lên lịch hoặc Tạm dừng.")

    with transaction.atomic():
        if campaign.status in ("draft", "scheduled"):
            contacts = list(resolve_audience(campaign))
            if not contacts:
                raise ValueError(
                    "Không có liên hệ hợp lệ nào khớp điều kiện gửi (hoặc tất cả đã hủy đăng ký)."
                )
            recipients = [
                CampaignRecipient(
                    campaign=campaign,
                    contact=c,
                    email=c.email,
                    full_name=c.full_name,
                )
                for c in contacts
            ]
            CampaignRecipient.objects.bulk_create(recipients, ignore_conflicts=True)
            campaign.total_recipients = campaign.recipients.count()
            campaign.started_at = timezone.now()

        campaign.status = "sending"
        if sent_by is not None:
            campaign.sent_by = sent_by
        campaign.save(update_fields=["status", "total_recipients", "started_at", "sent_by", "updated_at"])

    use_queue = getattr(settings, "TASKS_QUEUE", "immediate") == "database" and not sync
    if use_queue:
        from .tasks import deliver_campaign_task

        deliver_campaign_task.enqueue(str(campaign.pk))
    else:
        deliver_campaign(str(campaign.pk))
        campaign.refresh_from_db()
    return campaign


def deliver_campaign(campaign_id: str) -> None:
    """Process pending CampaignRecipients with rate-limiting and pause/cancel checks."""
    campaign = EmailCampaign.objects.filter(pk=campaign_id).first()
    if not campaign or campaign.status != "sending":
        return

    delay = campaign.throttle_seconds
    if delay <= 0 and email_config.active_provider() == "smtp":
        # Protect Microsoft Exchange from hitting per-minute receive connector throttling.
        delay = 2.0

    pending_ids = list(
        campaign.recipients.filter(status="pending").order_by("created_at").values_list("pk", flat=True)
    )
    for idx, rec_id in enumerate(pending_ids):
        # Re-check status so Pause / Cancel takes effect immediately between messages.
        current_status = EmailCampaign.objects.filter(pk=campaign_id).values_list("status", flat=True).first()
        if current_status != "sending":
            return

        rec = CampaignRecipient.objects.select_related("contact").filter(pk=rec_id, status="pending").first()
        if rec is None:
            continue

        if rec.contact.status != "subscribed":
            rec.status = "skipped"
            rec.error_message = f"Bỏ qua do trạng thái liên hệ: {rec.contact.status}"
            rec.save(update_fields=["status", "error_message", "updated_at"])
            EmailCampaign.objects.filter(pk=campaign_id).update(skipped_count=F("skipped_count") + 1)
            continue

        subject, body, unsub_url = render_campaign_email(campaign, contact=rec.contact, recipient=rec)
        log = EmailLog.objects.create(
            template_code=f"campaign_{campaign.slug}"[:100],
            recipient_email=rec.email,
            recipient_name=rec.full_name,
            brand=campaign.brand,
            subject=subject,
            rendered_html=body,
            sent_by=campaign.sent_by,
        )
        try:
            message_id = send_email(
                to=rec.email,
                subject=subject,
                html=body,
                idempotency_key=f"camp-{campaign.pk}-{rec.pk}",
                brand=campaign.brand,
                kind="learner",
                headers={
                    "List-Unsubscribe": f"<{unsub_url}>",
                    "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
                },
            )
        except ResendError as exc:
            err = str(exc)[:500]
            log.status, log.error_message = "failed", err
            log.save(update_fields=["status", "error_message", "updated_at"])
            rec.status, rec.error_message, rec.email_log = "failed", err, log
            rec.save(update_fields=["status", "error_message", "email_log", "updated_at"])
            EmailCampaign.objects.filter(pk=campaign_id).update(failed_count=F("failed_count") + 1)
            logger.warning("Campaign %s failed for %s: %s", campaign.slug, rec.email, err)
        else:
            now = timezone.now()
            log.status = "sent" if message_id else "simulated"
            log.resend_message_id = message_id
            log.sent_at = now
            log.save(update_fields=["status", "resend_message_id", "sent_at", "updated_at"])

            rec.status = "sent"
            rec.email_log = log
            rec.sent_at = now
            rec.save(update_fields=["status", "email_log", "sent_at", "updated_at"])
            MarketingContact.objects.filter(pk=rec.contact_id).update(last_sent_at=now)
            EmailCampaign.objects.filter(pk=campaign_id).update(sent_count=F("sent_count") + 1)

        if delay > 0 and idx + 1 < len(pending_ids):
            time.sleep(delay)

    # Mark completed if no pending recipients remain and campaign wasn't paused/cancelled.
    if not CampaignRecipient.objects.filter(campaign_id=campaign_id, status="pending").exists():
        EmailCampaign.objects.filter(pk=campaign_id, status="sending").update(
            status="sent", completed_at=timezone.now()
        )


def sync_webhook_event(email_log: EmailLog, event_type: str) -> None:
    """Mirror Resend webhook events onto CampaignRecipient, EmailCampaign, and MarketingContact."""
    rec = CampaignRecipient.objects.select_related("contact", "campaign").filter(email_log=email_log).first()
    if rec is None:
        return

    now = timezone.now()
    if event_type == "email.delivered" and rec.status == "sent":
        rec.status = "delivered"
        rec.save(update_fields=["status", "updated_at"])
    elif event_type == "email.opened":
        first_open = rec.opened_at is None
        rec.opened_at = rec.opened_at or now
        if rec.status in ("sent", "delivered"):
            rec.status = "opened"
        rec.save(update_fields=["status", "opened_at", "updated_at"])
        if first_open:
            EmailCampaign.objects.filter(pk=rec.campaign_id).update(open_count=F("open_count") + 1)
        MarketingContact.objects.filter(pk=rec.contact_id).update(
            last_opened_at=now,
            open_count=F("open_count") + 1,
            engagement_score=F("engagement_score") + 2,
        )
    elif event_type == "email.clicked":
        first_click = rec.clicked_at is None
        rec.clicked_at = rec.clicked_at or now
        rec.status = "clicked"
        rec.click_count = (rec.click_count or 0) + 1
        rec.save(update_fields=["status", "clicked_at", "click_count", "updated_at"])
        if first_click:
            EmailCampaign.objects.filter(pk=rec.campaign_id).update(click_count=F("click_count") + 1)
        MarketingContact.objects.filter(pk=rec.contact_id).update(
            last_clicked_at=now,
            click_count=F("click_count") + 1,
            engagement_score=F("engagement_score") + 5,
        )
    elif event_type == "email.bounced":
        rec.status = "bounced"
        rec.save(update_fields=["status", "updated_at"])
        MarketingContact.objects.filter(pk=rec.contact_id).update(status="bounced")
    elif event_type == "email.complained":
        rec.status = "complained"
        rec.save(update_fields=["status", "updated_at"])
        MarketingContact.objects.filter(pk=rec.contact_id).update(status="complained")

"""Runs inside the backend container (piped by task.sh ews-probe): SaveOnly EWS probes from the production network path."""

import base64

import django

django.setup()
from apps.notifications import config as ec, ews  # noqa: E402

sc = ec.smtp_settings()
host, user, pw = sc["host"] or "email.tnginter.com", sc["username"], sc["password"]
print("provider:", ec.active_provider(), "| host:", host, "| user:", user)

PROBES = {
    "plain": "hello",
    "html-small": "<html><body><p>hello</p></body></html>",
    "html-style": "<html><head><style>a{color:red}</style></head><body><a href='https://twings.edu.vn/'>x</a></body></html>",
}
for label, body in PROBES.items():
    mime = ews._build_mime_bytes(
        from_email="training@twings.edu.vn",
        to="training@twings.edu.vn",
        subject="probe " + label,
        html=body,
        cc=None,
        bcc=None,
        reply_to="",
        attachments=None,
        headers=None,
    )
    soap = (
        '<?xml version="1.0" encoding="utf-8"?>'
        f'<soap:Envelope xmlns:soap="{ews._SOAP_NS}" xmlns:t="{ews._T_NS}" xmlns:m="{ews._M_NS}">'
        '<soap:Body><m:CreateItem MessageDisposition="SaveOnly"><m:Items><t:Message>'
        f'<t:MimeContent CharacterSet="UTF-8">{base64.b64encode(mime).decode()}</t:MimeContent>'
        "</t:Message></m:Items></m:CreateItem></soap:Body></soap:Envelope>"
    )
    try:
        r = ews._post_ews(host, user, pw, soap, timeout=20)
        print(f"[{label}] HTTP {r.status_code} {r.headers.get('Content-Type')} len={len(r.text)}")
        print("   parsed:", ews._parse_ews_response(r.text)[:2])
        print("   head:", r.text[:400].replace("\n", " "))
    except Exception as exc:  # noqa: BLE001
        print(f"[{label}] ERR {type(exc).__name__}: {exc}")


# --- Real-content probes: full wrapped template HTML, headers, and real SendAndSaveCopy to the mailbox itself ---
from apps.marketing.templates_library import MSB_KHOA_09_HTML  # noqa: E402
from apps.notifications import layout  # noqa: E402
from apps.notifications.engine import interpolate  # noqa: E402

ctx = {**ec.global_context("twings"), "first_name": "An", "full_name": "An", "courses": "", "unsubscribe_url": "https://twings.edu.vn/u"}
real_html = layout.wrap(interpolate(MSB_KHOA_09_HTML, ctx), "twings")
print("real html bytes:", len(real_html))
for mode in ("SaveOnly", "SendAndSaveCopy"):
    mime = ews._build_mime_bytes(
        from_email="TWings Academy <training@twings.edu.vn>",
        to="training@twings.edu.vn",
        subject="[TEST] probe real content " + mode,
        html=real_html,
        cc=None,
        bcc=None,
        reply_to="",
        attachments=None,
        headers={"List-Unsubscribe": "<https://twings.edu.vn/u>", "List-Unsubscribe-Post": "List-Unsubscribe=One-Click"},
    )
    print(mode, "mime bytes:", len(mime))
    soap = (
        '<?xml version="1.0" encoding="utf-8"?>'
        f'<soap:Envelope xmlns:soap="{ews._SOAP_NS}" xmlns:t="{ews._T_NS}" xmlns:m="{ews._M_NS}">'
        f'<soap:Body><m:CreateItem MessageDisposition="{mode}"><m:Items><t:Message>'
        f'<t:MimeContent CharacterSet="UTF-8">{base64.b64encode(mime).decode()}</t:MimeContent>'
        "</t:Message></m:Items></m:CreateItem></soap:Body></soap:Envelope>"
    )
    try:
        r = ews._post_ews(host, user, pw, soap, timeout=25)
        print(f"[real {mode}] HTTP {r.status_code} {r.headers.get('Content-Type')} len={len(r.text)}")
        print("   parsed:", ews._parse_ews_response(r.text)[:2])
        if r.status_code >= 400 or "<s:Envelope" not in r.text:
            print("   body:", ews._summarize_non_xml(r.text))
    except Exception as exc:  # noqa: BLE001
        print(f"[real {mode}] ERR {type(exc).__name__}: {exc}")

# --- Latest real results recorded by the app (EmailLog) ---
from apps.notifications.models import EmailLog  # noqa: E402

print("=== Latest EmailLog entries ===")
import re  # noqa: E402

from django.conf import settings  # noqa: E402

print("PUBLIC_SITE_URL:", getattr(settings, "PUBLIC_SITE_URL", None), "| site_url():", ec.site_url())
for lg in EmailLog.objects.order_by("-created_at")[:8]:
    err = (lg.error_message or "")[:400].replace("\n", " ")
    print(lg.created_at.strftime("%d/%m %H:%M:%S"), lg.status, lg.template_code, "->", lg.recipient_email, "|", err)
last = EmailLog.objects.filter(status="sent").exclude(rendered_html="").order_by("-created_at").first()
if last:
    print("img src in last sent mail:", sorted(set(re.findall(r'<img[^>]+src="([^"]+)"', last.rendered_html)))[:6])

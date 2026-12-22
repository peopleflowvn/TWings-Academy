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


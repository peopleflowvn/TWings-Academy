"""Email delivery (Resend API and Office 365 / custom SMTP) and Svix-signed webhook verification."""

import base64
import hashlib
import hmac
import html as html_lib
import logging
import re
import smtplib
import ssl
import time
from email.message import EmailMessage
from email.utils import formatdate, make_msgid, parseaddr

import requests
from django.utils.html import strip_tags

from .layout import wrap

logger = logging.getLogger(__name__)

RESEND_API_URL = "https://api.resend.com/emails"
RESEND_DOMAINS_URL = "https://api.resend.com/domains"
# Keep interactive SMTP calls well under Gunicorn's 30s worker timeout so failed checks never stall tabs.
SMTP_TIMEOUT = 12
SMTP_CHECK_TIMEOUT = 8
WEBHOOK_TOLERANCE_SECONDS = 5 * 60


class ResendError(Exception):
    pass


# kind: "learner" (default: signed, archived), "internal" (staff notices: no signature, not archived),
# "sensitive" (sign-in codes, password links: never archived nor redirected to the test mailbox).
KINDS = ("learner", "internal", "sensitive")


def _decode_smtp(val) -> str:
    if isinstance(val, bytes):
        return val.decode("utf-8", "replace").strip()
    return str(val or "").strip()


def _html_to_text(html: str) -> str:
    """Plain-text fallback for MIME multipart/alternative (improves Exchange/Outlook deliverability)."""
    text = re.sub(r"(?i)<br\s*/?>", "\n", html or "")
    text = re.sub(r"(?i)</(p|div|tr|li|h[1-6])>", "\n", text)
    text = html_lib.unescape(strip_tags(text))
    lines = [line.strip() for line in text.splitlines()]
    return re.sub(r"\n{3,}", "\n\n", "\n".join(lines)).strip()


def _format_smtp_exception(exc: Exception, host: str, port: int) -> str:
    if isinstance(exc, ssl.SSLCertVerificationError):
        return (
            f"Chứng chỉ TLS/SSL của máy chủ SMTP ({host}:{port}) không hợp lệ hoặc không khớp tên miền: {exc}"
        )
    if isinstance(exc, ssl.SSLError):
        return (
            f"Lỗi bắt tay TLS/SSL với {host}:{port} ({exc}). "
            "Với Exchange cổng 587 hãy bật STARTTLS và tắt SSL trực tiếp."
        )
    msg = str(exc)
    if "no suitable authentication method" in msg.lower():
        return (
            f"Máy chủ SMTP ({host}:{port}) không hỗ trợ cơ chế đăng nhập hiện tại ({msg}). "
            "Với Microsoft Exchange cổng 587 cần bật STARTTLS để kích hoạt AUTH LOGIN."
        )
    return f"Không kết nối được máy chủ SMTP ({host}:{port}): {exc}"


def _build_smtp_message(
    *,
    from_email: str,
    to: str,
    subject: str,
    html: str,
    cc: list[str],
    reply_to: str,
    attachments: list[dict] | None,
    envelope_from: str,
    headers: dict[str, str] | None = None,
) -> tuple[EmailMessage, str]:
    msg = EmailMessage()
    msg["From"] = from_email
    msg["To"] = to
    if cc:
        msg["Cc"] = ", ".join(cc)
    if reply_to:
        msg["Reply-To"] = reply_to
    msg["Subject"] = subject
    msg["Date"] = formatdate(localtime=True)
    domain = envelope_from.split("@", 1)[1] if "@" in envelope_from else None
    msg_id = make_msgid(domain=domain)
    msg["Message-ID"] = msg_id
    for h_name, h_val in (headers or {}).items():
        if h_name and h_val:
            msg[h_name] = h_val
    plain_text = _html_to_text(html)
    if plain_text:
        msg.set_content(plain_text)
        msg.add_alternative(html, subtype="html")
    else:
        msg.set_content(html, subtype="html")
    for att in attachments or []:
        content_type = str(att.get("content_type") or "application/octet-stream")
        maintype, _, subtype = content_type.partition("/")
        if not subtype:
            maintype, subtype = "application", "octet-stream"
        msg.add_attachment(
            att["content"],
            maintype=maintype,
            subtype=subtype,
            filename=att["filename"],
        )
    return msg, msg_id


def _smtp_send(
    smtp_cfg: dict,
    msg: EmailMessage,
    envelope_from: str,
    all_recipients: list[str],
    *,
    timeout: int = SMTP_TIMEOUT,
    retries: int = 0,
) -> str:
    """Send a MIME message via SMTP (Exchange / custom). Separated so tests can mock it."""
    host = smtp_cfg["host"]
    port = smtp_cfg["port"]
    username = smtp_cfg["username"]
    password = smtp_cfg["password"]
    use_tls = smtp_cfg["use_tls"]
    use_ssl = smtp_cfg["use_ssl"]

    ctx = ssl.create_default_context()
    last_timeout: Exception | None = None
    attempts = max(1, retries + 1)
    for attempt in range(attempts):
        try:
            if use_ssl:
                conn_cls = smtplib.SMTP_SSL
                conn_kwargs = {"host": host, "port": port, "timeout": timeout, "context": ctx}
            else:
                conn_cls = smtplib.SMTP
                conn_kwargs = {"host": host, "port": port, "timeout": timeout}
            with conn_cls(**conn_kwargs) as smtp:
                smtp.ehlo()
                if not use_ssl and use_tls:
                    smtp.starttls(context=ctx)
                    smtp.ehlo()
                smtp.login(username, password)
                smtp.send_message(msg, from_addr=envelope_from, to_addrs=all_recipients)
            return str(msg["Message-ID"] or "")[:100]
        except TimeoutError as exc:
            last_timeout = exc
            if attempt + 1 < attempts:
                logger.warning("SMTP timeout (%s:%s), retrying once...", host, port)
                time.sleep(1)
                continue
            logger.warning("SMTP timeout (%s:%s): %s", host, port, exc)
            raise ResendError(_format_smtp_exception(exc, host, port)) from exc
        except smtplib.SMTPAuthenticationError as exc:
            err = _decode_smtp(exc.smtp_error) or str(exc)
            logger.warning("SMTP authentication failed (%s:%s): %s", host, port, exc.smtp_code)
            raise ResendError(f"Đăng nhập SMTP thất bại ({exc.smtp_code}): {err}") from exc
        except smtplib.SMTPRecipientsRefused as exc:
            details = "; ".join(
                f"{addr}: {code} {_decode_smtp(err)}" for addr, (code, err) in exc.recipients.items()
            )
            raise ResendError(f"SMTP từ chối người nhận: {details}") from exc
        except smtplib.SMTPResponseException as exc:
            code = exc.smtp_code or 500
            err = _decode_smtp(exc.smtp_error) or str(exc)
            logger.warning("SMTP rejected email (%s:%s): %s %s", host, port, code, err[:300])
            raise ResendError(f"SMTP trả lỗi {code}: {err}") from exc
        except (smtplib.SMTPException, ssl.SSLError, OSError) as exc:
            logger.warning("SMTP network/protocol error (%s:%s): %s", host, port, exc)
            raise ResendError(_format_smtp_exception(exc, host, port)) from exc
    raise ResendError(_format_smtp_exception(last_timeout or TimeoutError("timed out"), host, port))


def send_email(
    *,
    to: str,
    subject: str,
    html: str,
    idempotency_key: str,
    cc: list[str] | None = None,
    bcc: list[str] | None = None,
    reply_to: str = "",
    attachments: list[dict] | None = None,
    brand: str = "twings",
    kind: str = "learner",
    headers: dict[str, str] | None = None,
    provider_override: str | None = None,
) -> str | None:
    """
    Send via the active provider (Resend or SMTP, with optional automatic failover) and return its
    message id, or None when no credentials are configured (sandbox mode: 'simulated').
    One message: `to` is a single person, `cc` / `bcc` are who else receives that same message.
    `attachments`: [{"filename": "lich-hoc.ics", "content": <bytes>, "content_type": "text/calendar"}].
    `brand`: "twings" (B2C) or "corporate" (B2B, TNTalent): sender, reply-to and e-mail frame.
    Sender, reply-to, archive copy and test redirect come from /app/content/email (config.py).
    """
    from . import config

    order = config.delivery_order(provider_override)
    ready_providers = [p for p in order if config.is_provider_ready(p)]
    if not ready_providers:
        return None

    wrapped_html = wrap(html, brand, signature=kind != "internal")
    errors: list[str] = []

    for provider in ready_providers:
        b = config.effective(brand, provider=provider)
        cur_to, cur_cc, cur_bcc = to, list(cc or []), list(bcc or [])
        cur_subject = subject
        if b["redirect_to"] and kind != "sensitive":
            # Test mode: nobody but the test mailbox receives anything.
            others = ", ".join([cur_to, *cur_cc, *cur_bcc])
            cur_subject = f"[THỬ NGHIỆM → {others}] {cur_subject}"[:300]
            cur_to, cur_cc, cur_bcc = b["redirect_to"], [], []
        elif b["bcc_archive"] and kind == "learner" and b["bcc_archive"] not in (cur_to, *cur_cc, *cur_bcc):
            cur_bcc.append(b["bcc_archive"])

        effective_reply_to = reply_to or b["reply_to"]

        try:
            if provider == "ews":
                from .ews import send_ews_email

                smtp_cfg = config.smtp_settings()
                try:
                    return send_ews_email(
                        host=smtp_cfg["host"],
                        username=smtp_cfg["username"],
                        password=smtp_cfg["password"],
                        from_email=b["sender"],
                        to=cur_to,
                        subject=cur_subject,
                        html=wrapped_html,
                        cc=cur_cc,
                        bcc=cur_bcc,
                        reply_to=effective_reply_to,
                        attachments=attachments,
                        headers=headers,
                    )
                except ValueError as exc:
                    raise ResendError(str(exc)) from exc

            if provider == "smtp":
                smtp_cfg = config.smtp_settings()
                envelope_from = parseaddr(b["sender"])[1] or (
                    smtp_cfg["username"] if "@" in smtp_cfg["username"] else ""
                )
                all_recipients = [cur_to, *cur_cc, *cur_bcc]
                msg, _ = _build_smtp_message(
                    from_email=b["sender"],
                    to=cur_to,
                    subject=cur_subject,
                    html=wrapped_html,
                    cc=cur_cc,
                    reply_to=effective_reply_to,
                    attachments=attachments,
                    envelope_from=envelope_from,
                    headers=headers,
                )
                return _smtp_send(smtp_cfg, msg, envelope_from, all_recipients)

            api_key = config.api_key()
            plain_text = _html_to_text(wrapped_html)
            payload = {
                "from": b["sender"],
                "to": [cur_to],
                "subject": cur_subject,
                "html": wrapped_html,
                **({"text": plain_text} if plain_text else {}),
            }
            if headers:
                payload["headers"] = {k: v for k, v in headers.items() if k and v}
            if cur_cc:
                payload["cc"] = cur_cc
            if cur_bcc:
                payload["bcc"] = cur_bcc
            if effective_reply_to:
                payload["reply_to"] = effective_reply_to
            if attachments:
                payload["attachments"] = [
                    {
                        "filename": a["filename"],
                        "content": base64.b64encode(a["content"]).decode(),
                        **({"content_type": a["content_type"]} if a.get("content_type") else {}),
                    }
                    for a in attachments
                ]
            try:
                response = requests.post(
                    RESEND_API_URL,
                    json=payload,
                    headers={"Authorization": f"Bearer {api_key}", "Idempotency-Key": idempotency_key},
                    timeout=10,
                )
            except requests.RequestException as exc:
                raise ResendError("Không kết nối được Resend") from exc
            if response.status_code >= 400:
                # Never log the request (it carries the key); the response body is safe to keep.
                logger.warning("Resend rejected email: %s %s", response.status_code, response.text[:300])
                raise ResendError(_message(response) or f"Resend trả lỗi {response.status_code}")
            return response.json().get("id")
        except ResendError as exc:
            errors.append(f"{provider.upper()}: {exc}")
            if len(ready_providers) > 1 and provider != ready_providers[-1]:
                logger.warning(
                    "Email primary channel %s failed (%s); falling back to next channel", provider, exc
                )
                continue
            if len(errors) > 1:
                raise ResendError(" | ".join(errors)) from exc
            raise
    return None


def _message(response) -> str:
    try:
        return str(response.json().get("message", ""))
    except ValueError:
        return ""


def check_smtp_connection(smtp_cfg: dict | None = None) -> dict:
    """Verify SMTP connectivity, TLS/SSL handshake, and authentication without sending an e-mail."""
    from . import config

    cfg = smtp_cfg if smtp_cfg is not None else config.smtp_settings()
    host = cfg.get("host", "")
    port = cfg.get("port", 587)
    username = cfg.get("username", "")
    password = cfg.get("password", "")
    use_tls = cfg.get("use_tls", True)
    use_ssl = cfg.get("use_ssl", False)

    if not (host and username and password):
        return {
            "ok": False,
            "provider": "smtp",
            "detail": (
                "Chưa cấu hình đủ máy chủ, tài khoản và mật khẩu SMTP "
                "(chế độ mô phỏng: thư không được gửi đi)."
            ),
        }
    ctx = ssl.create_default_context()
    try:
        if use_ssl:
            conn_cls = smtplib.SMTP_SSL
            conn_kwargs = {"host": host, "port": port, "timeout": SMTP_CHECK_TIMEOUT, "context": ctx}
        else:
            conn_cls = smtplib.SMTP
            conn_kwargs = {"host": host, "port": port, "timeout": SMTP_CHECK_TIMEOUT}
        with conn_cls(**conn_kwargs) as smtp:
            smtp.ehlo()
            if not use_ssl and use_tls:
                smtp.starttls(context=ctx)
                smtp.ehlo()
            smtp.login(username, password)
        return {
            "ok": True,
            "provider": "smtp",
            "detail": f"Đăng nhập SMTP thành công ({host}:{port} · {username}).",
        }
    except smtplib.SMTPAuthenticationError as exc:
        err = _decode_smtp(exc.smtp_error) or str(exc)
        return {
            "ok": False,
            "provider": "smtp",
            "detail": f"Sai tài khoản/mật khẩu hoặc SMTP AUTH chưa bật ({exc.smtp_code}): {err}",
        }
    except (smtplib.SMTPException, ssl.SSLError, TimeoutError, OSError) as exc:
        return {
            "ok": False,
            "provider": "smtp",
            "detail": _format_smtp_exception(exc, host, port),
        }


def check_connection(api_key: str | None = None, provider: str | None = None) -> dict:
    """
    Verify the requested (or active) provider connection.
    For SMTP: connect, negotiate TLS/SSL, and authenticate.
    For Resend: check if the key is valid and list sending domains (status, region).
    """
    from . import config

    target = (
        provider
        if provider in config.PROVIDERS
        else ("resend" if api_key is not None else config.active_provider())
    )
    if target == "ews":
        from .ews import check_ews_connection

        cfg = config.smtp_settings()
        return check_ews_connection(cfg["host"], cfg["username"], cfg["password"])
    if target == "smtp":
        return check_smtp_connection()

    key = api_key if api_key is not None else config.api_key()
    if not key:
        return {
            "ok": False,
            "provider": "resend",
            "detail": "Chưa có khóa API Resend (chế độ mô phỏng: thư không được gửi đi).",
        }
    try:
        response = requests.get(RESEND_DOMAINS_URL, headers={"Authorization": f"Bearer {key}"}, timeout=10)
    except requests.RequestException:
        return {"ok": False, "provider": "resend", "detail": "Không kết nối được Resend."}
    if response.status_code in (401, 403) and "restricted" in response.text:
        return {
            "ok": True,
            "provider": "resend",
            "restricted": True,
            "domains": [],
            "detail": "Khóa hợp lệ, chỉ có quyền gửi (không xem được danh sách tên miền).",
        }
    if response.status_code in (401, 403):
        return {"ok": False, "provider": "resend", "detail": "Khóa API không hợp lệ hoặc đã bị thu hồi."}
    if response.status_code >= 400:
        return {
            "ok": False,
            "provider": "resend",
            "detail": _message(response) or f"Resend trả lỗi {response.status_code}",
        }
    domains = [
        {
            "name": d.get("name", ""),
            "status": d.get("status", ""),
            "region": d.get("region", ""),
            "created_at": d.get("created_at", ""),
        }
        for d in response.json().get("data", [])
    ]
    return {"ok": True, "provider": "resend", "restricted": False, "domains": domains, "detail": ""}


class InvalidSignature(Exception):
    pass


def verify_svix_signature(
    *, secret: str, msg_id: str, timestamp: str, signature_header: str, body: bytes
) -> None:
    """
    Verify a Svix webhook (used by Resend): HMAC-SHA256 over "{id}.{timestamp}.{body}" with the
    base64 secret after the "whsec_" prefix. Rejects stale timestamps to stop replays.
    """
    if not (secret and msg_id and timestamp and signature_header):
        raise InvalidSignature("missing headers")
    try:
        ts = int(timestamp)
    except ValueError as exc:
        raise InvalidSignature("bad timestamp") from exc
    if abs(time.time() - ts) > WEBHOOK_TOLERANCE_SECONDS:
        raise InvalidSignature("timestamp outside tolerance")

    key = base64.b64decode(secret.removeprefix("whsec_"))
    signed = f"{msg_id}.{timestamp}.".encode() + body
    expected = base64.b64encode(hmac.new(key, signed, hashlib.sha256).digest()).decode()

    for candidate in signature_header.split():
        version, _, sig = candidate.partition(",")
        if version == "v1" and hmac.compare_digest(sig, expected):
            return
    raise InvalidSignature("no matching signature")

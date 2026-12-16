"""Tests for Microsoft Exchange (email.tnginter.com) / custom SMTP delivery alongside Resend."""

import smtplib
from unittest import mock

import pytest

from apps.core.models import SiteConfig
from apps.corporate.communications import internal_domains
from apps.notifications import config, resend
from apps.notifications.outbox import send_logged
from tests.conftest import Role

pytestmark = pytest.mark.django_db


def _configure_smtp():
    config.save(
        {
            "provider": "smtp",
            "smtp_host": "email.tnginter.com",
            "smtp_port": 587,
            "smtp_username": "training@twings.edu.vn",
            "smtp_use_tls": True,
            "smtp_use_ssl": False,
        },
        secrets={"smtp_password": "super-secret-exchange-password"},
    )


def test_smtp_password_is_encrypted_and_hint_never_leaks_password(staff_client, settings):
    settings.RESEND_API_KEY = ""
    settings.SMTP_PASSWORD = ""
    admin = staff_client(Role.SUPER_ADMIN)
    url = "/api/v1/staff/emails/settings/"

    res = admin.put(
        url,
        {
            "settings": {
                "provider": "smtp",
                "smtpHost": "email.tnginter.com",
                "smtpPort": 587,
                "smtpUsername": "training@twings.edu.vn",
                "smtpUseTls": True,
                "smtpUseSsl": False,
            },
            "smtpPassword": "super-secret-password-9999",
        },
        format="json",
    )
    assert res.status_code == 200, res.content
    body_text = res.content.decode()
    assert "super-secret-password-9999" not in body_text
    assert "9999" not in body_text  # SMTP password hint must stay empty

    payload = res.json()
    assert payload["provider"] == "smtp"
    assert payload["live"] is True
    assert payload["secrets"]["smtpPassword"] == {"source": "system", "hint": ""}
    assert payload["effective"]["twings"]["fromAddress"] == "training@twings.edu.vn"
    assert payload["effective"]["twings"]["sender"] == "TWings Academy <training@twings.edu.vn>"
    assert "twings.edu.vn" in internal_domains()

    stored = SiteConfig.objects.get(key=SiteConfig.KEY_EMAIL_SETTINGS).data
    assert stored["smtp_password_enc"].startswith("enc1:")
    assert config.smtp_password() == "super-secret-password-9999"

    # Clearing password turns live off
    cleared = admin.put(url, {"smtpPassword": ""}, format="json")
    assert cleared.status_code == 200
    assert cleared.json()["live"] is False
    assert cleared.json()["secrets"]["smtpPassword"]["source"] == ""


def test_smtp_domain_username_does_not_corrupt_from_header(settings):
    settings.RESEND_FROM_EMAIL = "TWings Academy <training@twings.edu.vn>"
    config.save(
        {
            "provider": "smtp",
            "smtp_host": "email.tnginter.com",
            "smtp_username": r"TNGINTER\training",
        },
        secrets={"smtp_password": "secret"},
    )
    eff = config.effective("twings")
    assert eff["from_address"] == "training@twings.edu.vn"
    assert eff["sender"] == "TWings Academy <training@twings.edu.vn>"


def test_smtp_missing_host_stays_simulated_without_office365_fallback(settings):
    settings.SMTP_HOST = ""
    config.save(
        {"provider": "smtp", "smtp_host": "", "smtp_username": "training@twings.edu.vn"},
        secrets={"smtp_password": "secret"},
    )
    assert config.is_live() is False
    log = send_logged(to="hocvien@example.com", subject="Test", html="<p>Hi</p>", sync=True)
    assert log.status == "simulated"


def test_smtp_settings_validation_rejects_tls_and_ssl_together_and_bad_port(staff_client):
    admin = staff_client(Role.SUPER_ADMIN)
    url = "/api/v1/staff/emails/settings/"

    bad = admin.put(
        url,
        {
            "settings": {
                "provider": "smtp",
                "smtpHost": "bad host with spaces",
                "smtpPort": 70000,
                "smtpUseTls": True,
                "smtpUseSsl": True,
            }
        },
        format="json",
    )
    assert bad.status_code == 400
    assert set(bad.json()["errors"]) == {"smtpHost", "smtpPort", "smtpUseSsl"}


def test_send_via_smtp_builds_multipart_mime_with_cc_bcc_reply_to_and_attachments(monkeypatch):
    _configure_smtp()
    captured = {}

    def fake_smtp_send(smtp_cfg, msg, envelope_from, all_recipients):
        captured["cfg"] = smtp_cfg
        captured["from"] = msg["From"]
        captured["to"] = msg["To"]
        captured["cc"] = msg["Cc"]
        captured["bcc_header"] = msg["Bcc"]
        captured["reply_to"] = msg["Reply-To"]
        captured["subject"] = msg["Subject"]
        captured["envelope_from"] = envelope_from
        captured["recipients"] = all_recipients
        captured["body_types"] = [
            part.get_content_type()
            for part in msg.walk()
            if part.get_content_maintype() == "text" and part.get_content_disposition() != "attachment"
        ]
        captured["attachments"] = [
            (part.get_filename(), part.get_content_type(), part.get_payload(decode=True))
            for part in msg.iter_attachments()
        ]
        return "<msg-smtp-1@twings.edu.vn>"

    monkeypatch.setattr(resend, "_smtp_send", fake_smtp_send)
    resend_post = mock.MagicMock()
    monkeypatch.setattr(resend.requests, "post", resend_post)

    log = send_logged(
        to="hocvien@example.com",
        cc=["cc@example.com"],
        bcc=["bcc@example.com"],
        reply_to="hotro@twings.edu.vn",
        subject="Lịch khai giảng",
        html="<p>Chào học viên</p>",
        attachments=[
            {"filename": "lich-hoc.ics", "content": b"BEGIN:VCALENDAR", "content_type": "text/calendar"}
        ],
        sync=True,
    )

    resend_post.assert_not_called()
    assert log.status == "sent"
    assert log.resend_message_id == "<msg-smtp-1@twings.edu.vn>"
    assert captured["cfg"]["host"] == "email.tnginter.com"
    assert captured["cfg"]["password"] == "super-secret-exchange-password"
    assert captured["from"] == "TWings Academy <training@twings.edu.vn>"
    assert captured["envelope_from"] == "training@twings.edu.vn"
    assert captured["to"] == "hocvien@example.com"
    assert captured["cc"] == "cc@example.com"
    assert captured["bcc_header"] is None  # BCC stays hidden from headers
    assert captured["reply_to"] == "hotro@twings.edu.vn"
    assert captured["recipients"] == ["hocvien@example.com", "cc@example.com", "bcc@example.com"]
    assert captured["body_types"] == ["text/plain", "text/html"]
    assert captured["attachments"] == [("lich-hoc.ics", "text/calendar", b"BEGIN:VCALENDAR")]


def test_smtp_auth_error_and_missing_starttls_diagnostics(monkeypatch):
    _configure_smtp()

    class FakeAuthFailSMTP:
        def __init__(self, **kwargs):
            pass

        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

        def ehlo(self):
            pass

        def starttls(self, context=None):
            pass

        def login(self, user, password):
            raise smtplib.SMTPAuthenticationError(535, b"5.7.3 Authentication unsuccessful")

    monkeypatch.setattr(resend.smtplib, "SMTP", FakeAuthFailSMTP)
    with pytest.raises(resend.ResendError, match="535"):
        send_logged(to="hocvien@example.com", subject="Test", html="<p>Hi</p>", sync=True)

    class FakeNoAuthSMTP(FakeAuthFailSMTP):
        def login(self, user, password):
            raise smtplib.SMTPException("No suitable authentication method found.")

    monkeypatch.setattr(resend.smtplib, "SMTP", FakeNoAuthSMTP)
    result = resend.check_smtp_connection()
    assert result["ok"] is False
    assert "STARTTLS" in result["detail"]


def test_check_connection_endpoint_for_smtp(staff_client, monkeypatch):
    _configure_smtp()
    called = {}

    class FakeSMTP:
        def __init__(self, host, port, timeout):
            called["host"] = host
            called["port"] = port

        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

        def ehlo(self):
            pass

        def starttls(self, context=None):
            called["starttls"] = True

        def login(self, user, password):
            called["user"] = user
            called["password"] = password

    monkeypatch.setattr(resend.smtplib, "SMTP", FakeSMTP)

    admin = staff_client(Role.SUPER_ADMIN)
    res = admin.post("/api/v1/staff/emails/settings/check/")
    assert res.status_code == 200
    data = res.json()
    assert data["ok"] is True
    assert data["provider"] == "smtp"
    assert "training@twings.edu.vn" in data["detail"]
    assert called == {
        "host": "email.tnginter.com",
        "port": 587,
        "starttls": True,
        "user": "training@twings.edu.vn",
        "password": "super-secret-exchange-password",
    }

"""
Microsoft Exchange Web Services (EWS) over HTTPS 443 with pure-Python NTLMv2 authentication.

Zero extra pip dependencies (works on OpenSSL 3 / Python 3.13 without hashlib MD4).
Allows sending directly from on-premises Microsoft Exchange (e.g. https://email.tnginter.com/EWS/Exchange.asmx)
when outbound/inbound SMTP port 587 is firewalled.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import html as html_lib
import logging
import os
import re
import struct
import time
import xml.etree.ElementTree as ET
from email import policy as email_policy
from email.message import EmailMessage
from email.utils import formatdate

import requests
from requests.auth import AuthBase

logger = logging.getLogger(__name__)

EWS_TIMEOUT = 15
EWS_CHECK_TIMEOUT = 10

_SOAP_NS = "http://schemas.xmlsoap.org/soap/envelope/"
_T_NS = "http://schemas.microsoft.com/exchange/services/2006/types"
_M_NS = "http://schemas.microsoft.com/exchange/services/2006/messages"


# ------------------------------------------------------------------ Pure-Python MD4 (RFC 1320)
def _lrot32(val: int, n: int) -> int:
    return ((val << n) | (val >> (32 - n))) & 0xFFFFFFFF


def _md4(data: bytes) -> bytes:
    """RFC 1320 MD4 digest (needed for NTLM NT hash when OpenSSL 3 disables legacy MD4)."""
    orig_len_bits = (len(data) * 8) & 0xFFFFFFFFFFFFFFFF
    msg = bytearray(data)
    msg.append(0x80)
    while len(msg) % 64 != 56:
        msg.append(0)
    msg.extend(struct.pack("<Q", orig_len_bits))

    a0, b0, c0, d0 = 0x67452301, 0xEFCDAB89, 0x98BADCFE, 0x10325476
    for off in range(0, len(msg), 64):
        x = struct.unpack("<16I", msg[off : off + 64])
        a, b, c, d = a0, b0, c0, d0

        # Round 1
        for i in range(16):
            s = (3, 7, 11, 19)[i % 4]
            if i % 4 == 0:
                a = _lrot32((a + ((b & c) | (~b & d)) + x[i]) & 0xFFFFFFFF, s)
            elif i % 4 == 1:
                d = _lrot32((d + ((a & b) | (~a & c)) + x[i]) & 0xFFFFFFFF, s)
            elif i % 4 == 2:
                c = _lrot32((c + ((d & a) | (~d & b)) + x[i]) & 0xFFFFFFFF, s)
            else:
                b = _lrot32((b + ((c & d) | (~c & a)) + x[i]) & 0xFFFFFFFF, s)

        # Round 2
        r2_idx = (0, 4, 8, 12, 1, 5, 9, 13, 2, 6, 10, 14, 3, 7, 11, 15)
        for j, k in enumerate(r2_idx):
            s = (3, 5, 9, 13)[j % 4]
            if j % 4 == 0:
                a = _lrot32((a + ((b & c) | (b & d) | (c & d)) + x[k] + 0x5A827999) & 0xFFFFFFFF, s)
            elif j % 4 == 1:
                d = _lrot32((d + ((a & b) | (a & c) | (b & c)) + x[k] + 0x5A827999) & 0xFFFFFFFF, s)
            elif j % 4 == 2:
                c = _lrot32((c + ((d & a) | (d & b) | (a & b)) + x[k] + 0x5A827999) & 0xFFFFFFFF, s)
            else:
                b = _lrot32((b + ((c & d) | (c & a) | (d & a)) + x[k] + 0x5A827999) & 0xFFFFFFFF, s)

        # Round 3
        r3_idx = (0, 8, 4, 12, 2, 10, 6, 14, 1, 9, 5, 13, 3, 11, 7, 15)
        for j, k in enumerate(r3_idx):
            s = (3, 9, 11, 15)[j % 4]
            if j % 4 == 0:
                a = _lrot32((a + (b ^ c ^ d) + x[k] + 0x6ED9EBA1) & 0xFFFFFFFF, s)
            elif j % 4 == 1:
                d = _lrot32((d + (a ^ b ^ c) + x[k] + 0x6ED9EBA1) & 0xFFFFFFFF, s)
            elif j % 4 == 2:
                c = _lrot32((c + (d ^ a ^ b) + x[k] + 0x6ED9EBA1) & 0xFFFFFFFF, s)
            else:
                b = _lrot32((b + (c ^ d ^ a) + x[k] + 0x6ED9EBA1) & 0xFFFFFFFF, s)

        a0 = (a0 + a) & 0xFFFFFFFF
        b0 = (b0 + b) & 0xFFFFFFFF
        c0 = (c0 + c) & 0xFFFFFFFF
        d0 = (d0 + d) & 0xFFFFFFFF

    return struct.pack("<4I", a0, b0, c0, d0)


# ------------------------------------------------------------------ NTLMv2 AuthBase for requests
def _hmac_md5(key: bytes, msg: bytes) -> bytes:
    return hmac.new(key, msg, hashlib.md5).digest()


def _split_domain_user(username: str) -> tuple[str, str]:
    if "\\" in username:
        domain, user = username.split("\\", 1)
        return domain, user
    return "", username


def _ntlm_type1() -> bytes:
    # Flags: Negotiate Unicode (0x1) | Request Target (0x4) | NTLM (0x200) | Always Sign (0x8000)
    #        | Extended Session Security (0x80000) | 128-bit (0x20000000) | 56-bit (0x80000000)
    # NOTE: Do NOT set NTLMSSP_NEGOTIATE_VERSION (0x02000000) unless an 8-byte Version struct is appended.
    flags = 0xA0088205
    return b"NTLMSSP\x00" + struct.pack("<II", 1, flags) + b"\x00" * 16


def _build_cbt_av_pair(der_cert: bytes) -> bytes:
    """RFC 5929 tls-server-end-point Channel Binding Token (AV_ID 0x000A) for Exchange EPA."""
    hash_name = "sha256"
    try:
        from cryptography import x509

        cert = x509.load_der_x509_certificate(der_cert)
        sig_hash = cert.signature_hash_algorithm.name.lower() if cert.signature_hash_algorithm else ""
        if sig_hash in ("sha384", "sha512"):
            hash_name = sig_hash
    except Exception:  # noqa: BLE001, S110
        pass
    cert_hash = hashlib.new(hash_name, der_cert).digest()
    app_data = b"tls-server-end-point:" + cert_hash
    cbt = struct.pack("<IIIII", 0, 0, 0, 0, len(app_data)) + app_data
    cbt_hash = hashlib.md5(cbt, usedforsecurity=False).digest()
    return struct.pack("<HH", 0x000A, len(cbt_hash)) + cbt_hash


def _inject_cbt(target_info: bytes, der_cert: bytes | None) -> bytes:
    if not der_cert:
        return target_info
    cbt_pair = _build_cbt_av_pair(der_cert)
    # Strip trailing MsvAvEOL (0x0000, len 0) if present, append CBT, then re-append MsvAvEOL.
    if target_info.endswith(b"\x00\x00\x00\x00"):
        return target_info[:-4] + cbt_pair + b"\x00\x00\x00\x00"
    return target_info + cbt_pair + b"\x00\x00\x00\x00"


def _ntlm_type3(
    type2: bytes, domain: str, user: str, password: str, *, der_cert: bytes | None = None
) -> bytes:
    if len(type2) < 32 or not type2.startswith(b"NTLMSSP\x00"):
        raise ValueError("Invalid NTLM Type 2 challenge")
    server_challenge = type2[24:32]

    # Extract TargetInfo AV_PAIRs if present (bytes 40..48)
    target_info = b""
    if len(type2) >= 48:
        ti_len, _ti_max, ti_off = struct.unpack("<HHI", type2[40:48])
        if ti_len and ti_off + ti_len <= len(type2):
            target_info = type2[ti_off : ti_off + ti_len]

    target_info = _inject_cbt(target_info, der_cert)

    nt_hash = _md4(password.encode("utf-16-le"))
    ntowfv2 = _hmac_md5(nt_hash, (user.upper() + domain).encode("utf-16-le"))

    # Windows FILETIME (100-ns intervals since 1601-01-01)
    timestamp = int((time.time() + 11644473600) * 10_000_000)
    client_challenge = os.urandom(8)
    blob = (
        b"\x01\x01\x00\x00"
        b"\x00\x00\x00\x00"
        + struct.pack("<Q", timestamp)
        + client_challenge
        + b"\x00\x00\x00\x00"
        + target_info
        + b"\x00\x00\x00\x00"
    )
    nt_proof = _hmac_md5(ntowfv2, server_challenge + blob)
    nt_response = nt_proof + blob
    lm_response = _hmac_md5(ntowfv2, server_challenge + client_challenge) + client_challenge

    domain_b = domain.encode("utf-16-le")
    user_b = user.encode("utf-16-le")
    workstation_b = b""
    session_key_b = b""

    # Standard 64-byte Type 3 header (without NTLMSSP_NEGOTIATE_VERSION)
    offset = 64
    parts = [
        lm_response,
        nt_response,
        domain_b,
        user_b,
        workstation_b,
        session_key_b,
    ]
    sec_bufs = []
    for p in parts:
        sec_bufs.append(struct.pack("<HHI", len(p), len(p), offset))
        offset += len(p)

    flags = 0xA0088205
    header = b"NTLMSSP\x00" + struct.pack("<I", 3) + b"".join(sec_bufs) + struct.pack("<I", flags)
    return header + b"".join(parts)


def _extract_peer_cert(response) -> bytes | None:
    try:
        sock = response.raw._connection.sock  # noqa: SLF001
        if sock is not None and hasattr(sock, "getpeercert"):
            return sock.getpeercert(binary_form=True)
    except Exception:  # noqa: BLE001, S110
        pass
    return None


class HttpNtlmV2Auth(AuthBase):
    """Requests AuthBase performing HTTP NTLMv2 + TLS Channel Binding handshake."""

    def __init__(self, username: str, password: str):
        self.domain, self.user = _split_domain_user(username)
        self.password = password

    def __call__(self, r):
        r.headers["Connection"] = "Keep-Alive"
        r.register_hook("response", self._handle_401)
        return r

    def _handle_401(self, r, **kwargs):
        if r.status_code != 401:
            return r
        www_auth = r.headers.get("WWW-Authenticate", "")
        if "NTLM" not in www_auth:
            return r

        # Consume body and send Type 1 with empty body (required by IIS NTLM on POST).
        # Use stream=True so urllib3 keeps raw._connection alive for peer TLS cert extraction (EPA).
        _ = r.content
        r.close()
        prep1 = r.request.copy()
        prep1.body = None
        prep1.headers["Content-Length"] = "0"
        prep1.headers["Authorization"] = "NTLM " + base64.b64encode(_ntlm_type1()).decode("ascii")
        resp1 = r.connection.send(prep1, **{**kwargs, "stream": True})

        if resp1.status_code != 401:
            _ = resp1.content
            return resp1
        challenge_hdr = resp1.headers.get("WWW-Authenticate", "")
        token_b64 = ""
        for part in challenge_hdr.split(","):
            part = part.strip()
            if part.startswith("NTLM "):
                token_b64 = part[5:].strip()
                break
        if not token_b64:
            _ = resp1.content
            return resp1

        der_cert = _extract_peer_cert(resp1)
        type2 = base64.b64decode(token_b64)
        type3 = _ntlm_type3(type2, self.domain, self.user, self.password, der_cert=der_cert)

        _ = resp1.content
        resp1.close()
        prep2 = r.request.copy()
        prep2.headers["Authorization"] = "NTLM " + base64.b64encode(type3).decode("ascii")
        resp2 = resp1.connection.send(prep2, **kwargs)
        resp2.history.extend([r, resp1])
        return resp2


# ------------------------------------------------------------------ EWS SOAP operations
def ews_endpoint(host: str) -> str:
    clean = (host or "").strip().rstrip("/")
    if clean.startswith(("http://", "https://")):
        return clean if clean.lower().endswith(".asmx") else f"{clean}/EWS/Exchange.asmx"
    return f"https://{clean}/EWS/Exchange.asmx"


def _post_ews(host: str, username: str, password: str, soap_xml: str, *, timeout: int) -> requests.Response:
    url = ews_endpoint(host)
    with requests.Session() as sess:
        return sess.post(
            url,
            data=soap_xml.encode("utf-8"),
            headers={
                "Content-Type": "text/xml; charset=utf-8",
                "User-Agent": "TWings-Academy-EWS/1.0",
            },
            auth=HttpNtlmV2Auth(username, password),
            timeout=timeout,
            allow_redirects=False,
        )


def _summarize_non_xml(text: str) -> str:
    """Extract readable text from an HTML error/WAF page instead of raw <!DOCTYPE boilerplate."""
    cleaned = re.sub(r"(?is)<(script|style)\b[^>]*>.*?</\1>", " ", text or "")
    cleaned = html_lib.unescape(re.sub(r"<[^>]+>", " ", cleaned))
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    return cleaned[:260] or (text or "")[:250]


def _parse_ews_response(xml_text: str) -> tuple[bool, str, str]:
    """Return (ok, message_code_or_error, item_id)."""
    try:
        root = ET.fromstring(xml_text)  # noqa: S314 — trusted HTTPS response from configured Exchange server
    except ET.ParseError:
        return False, _summarize_non_xml(xml_text), ""

    for elem in root.iter():
        if elem.tag.endswith("ResponseMessage"):
            cls = elem.attrib.get("ResponseClass", "")
            code = ""
            msg = ""
            item_id = ""
            for child in elem.iter():
                if child.tag.endswith("ResponseCode") and child.text:
                    code = child.text.strip()
                elif child.tag.endswith("MessageText") and child.text:
                    msg = child.text.strip()
                elif child.tag.endswith("ItemId") and child.attrib.get("Id"):
                    item_id = child.attrib["Id"]
            if cls == "Success":
                return True, code or "NoError", item_id
            return False, f"{code}: {msg}".strip(": "), ""
    return False, xml_text[:250], ""


def check_ews_connection(host: str, username: str, password: str) -> dict:
    """Verify Exchange EWS reachability and NTLMv2 authentication over HTTPS 443."""
    if not (host and username and password):
        return {
            "ok": False,
            "provider": "ews",
            "detail": (
                "Chưa cấu hình đủ máy chủ, tài khoản và mật khẩu Exchange "
                "(chế độ mô phỏng: thư không được gửi đi)."
            ),
        }
    soap = (
        '<?xml version="1.0" encoding="utf-8"?>'
        f'<soap:Envelope xmlns:soap="{_SOAP_NS}" xmlns:t="{_T_NS}" xmlns:m="{_M_NS}">'
        "<soap:Body><m:GetFolder>"
        "<m:FolderShape><t:BaseShape>IdOnly</t:BaseShape></m:FolderShape>"
        '<m:FolderIds><t:DistinguishedFolderId Id="sentitems"/></m:FolderIds>'
        "</m:GetFolder></soap:Body></soap:Envelope>"
    )
    try:
        resp = _post_ews(host, username, password, soap, timeout=EWS_CHECK_TIMEOUT)
    except requests.RequestException as exc:
        return {
            "ok": False,
            "provider": "ews",
            "detail": f"Không kết nối được Exchange EWS ({ews_endpoint(host)}): {exc}",
        }
    if resp.status_code == 401:
        return {
            "ok": False,
            "provider": "ews",
            "detail": (
                "Đăng nhập Exchange EWS thất bại (401): sai tài khoản (VD: TNG\\training) hoặc mật khẩu."
            ),
        }
    if resp.status_code >= 400:
        return {
            "ok": False,
            "provider": "ews",
            "detail": f"Exchange EWS trả lỗi HTTP {resp.status_code}: {resp.text[:200]}",
        }
    ok, detail, _ = _parse_ews_response(resp.text)
    if ok:
        return {
            "ok": True,
            "provider": "ews",
            "detail": f"Đăng nhập Exchange EWS (HTTPS 443) thành công ({host} · {username}).",
        }
    return {"ok": False, "provider": "ews", "detail": f"Exchange EWS từ chối: {detail}"}


def _html_to_plain(html: str) -> str:
    text = re.sub(r"(?is)<(script|style)\b[^>]*>.*?</\1>", " ", html or "")
    text = re.sub(r"(?i)<br\s*/?>", "\n", text)
    text = re.sub(r"(?i)</(p|div|tr|li|h[1-6])>", "\n", text)
    text = html_lib.unescape(re.sub(r"<[^>]+>", "", text))
    lines = [line.strip() for line in text.splitlines()]
    return re.sub(r"\n{3,}", "\n\n", "\n".join(lines)).strip()


def _build_mime_bytes(
    *,
    from_email: str,
    to: str,
    subject: str,
    html: str,
    cc: list[str] | None,
    bcc: list[str] | None,
    reply_to: str,
    attachments: list[dict] | None,
    headers: dict[str, str] | None,
) -> bytes:
    msg = EmailMessage(policy=email_policy.SMTP)  # CRLF line endings, as Exchange expects in MimeContent
    if from_email:
        msg["From"] = from_email
    msg["To"] = to
    if cc:
        msg["Cc"] = ", ".join(cc)
    if bcc:
        msg["Bcc"] = ", ".join(bcc)
    if reply_to:
        msg["Reply-To"] = reply_to
    msg["Subject"] = subject
    msg["Date"] = formatdate(localtime=True)
    for h_name, h_val in (headers or {}).items():
        if h_name and h_val:
            msg[h_name] = h_val
    # base64 transfer encoding: Exchange MimeContent import mangles quoted-printable UTF-8 ("=9D", "\ufffd").
    plain_text = _html_to_plain(html)
    if plain_text:
        msg.set_content(plain_text, cte="base64")
        msg.add_alternative(html, subtype="html", cte="base64")
    else:
        msg.set_content(html, subtype="html", cte="base64")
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
    return msg.as_bytes()


def send_ews_email(
    *,
    host: str,
    username: str,
    password: str,
    to: str,
    subject: str,
    html: str,
    from_email: str = "",
    cc: list[str] | None = None,
    bcc: list[str] | None = None,
    reply_to: str = "",
    attachments: list[dict] | None = None,
    headers: dict[str, str] | None = None,
) -> str:
    """Send an HTML+plain MIME email via Exchange EWS CreateItem MimeContent (HTTPS 443, NTLMv2).

    Using Base64-encoded RFC 2822 MimeContent avoids raw HTML/CSS tags inside SOAP XML
    (which can trigger corporate WAF XSS false positives on public EWS endpoints) while
    preserving multipart/alternative text+HTML, custom headers, and attachments verbatim.
    """
    mime_bytes = _build_mime_bytes(
        from_email=from_email,
        to=to,
        subject=subject,
        html=html,
        cc=cc,
        bcc=bcc,
        reply_to=reply_to,
        attachments=attachments,
        headers=headers,
    )
    mime_b64 = base64.b64encode(mime_bytes).decode("ascii")

    soap = (
        '<?xml version="1.0" encoding="utf-8"?>'
        f'<soap:Envelope xmlns:soap="{_SOAP_NS}" xmlns:t="{_T_NS}" xmlns:m="{_M_NS}">'
        "<soap:Body>"
        '<m:CreateItem MessageDisposition="SendAndSaveCopy">'
        "<m:Items><t:Message>"
        f'<t:MimeContent CharacterSet="UTF-8">{mime_b64}</t:MimeContent>'
        "</t:Message></m:Items>"
        "</m:CreateItem>"
        "</soap:Body></soap:Envelope>"
    )

    try:
        resp = _post_ews(host, username, password, soap, timeout=EWS_TIMEOUT)
    except requests.RequestException as exc:
        raise ValueError(f"Không kết nối được Exchange EWS ({host}): {exc}") from exc

    if resp.status_code == 401:
        raise ValueError("Đăng nhập Exchange EWS thất bại (401): kiểm tra tài khoản và mật khẩu.")
    if resp.status_code in (301, 302, 303, 307, 308):
        loc = resp.headers.get("Location", "")
        raise ValueError(f"Exchange EWS chuyển hướng HTTP {resp.status_code} ({loc[:180]}).")
    if resp.status_code >= 400:
        raise ValueError(f"Exchange EWS trả lỗi HTTP {resp.status_code}: {_summarize_non_xml(resp.text)}")

    ok, detail, item_id = _parse_ews_response(resp.text)
    if not ok:
        raise ValueError(f"Exchange EWS từ chối gửi thư: {detail}")

    if item_id:
        return f"ews:{hashlib.sha256(item_id.encode()).hexdigest()[:24]}"
    return f"ews:{os.urandom(12).hex()}"

"""Excel (.xlsx) and CSV importer for the CRM Prospect Pool (MarketingContact)."""

from __future__ import annotations

import csv
import io
import re
import unicodedata

from django.core.exceptions import ValidationError
from django.core.validators import validate_email
from django.db import transaction

from apps.crm.matching import email_key
from apps.crm.models import Learner

from .models import AudienceList, ContactImportBatch, ContactTag, MarketingContact

MAX_IMPORT_ROWS = 20_000

FIELD_ALIASES: dict[str, tuple[str, ...]] = {
    "email": ("email", "e-mail", "mail", "dia chi email", "hop thu"),
    "full_name": ("ho ten", "ho va ten", "ten", "full name", "fullname", "name", "khach hang", "ung vien"),
    "phone": ("sdt", "so dien thoai", "dien thoai", "phone", "mobile", "tel", "di dong"),
    "area": ("khu vuc", "tinh", "tinh thanh", "thanh pho", "city", "area", "dia ban", "noi o"),
    "university": ("truong", "truong hoc", "dai hoc", "university", "school"),
    "major": ("nganh", "nganh hoc", "chuyen nganh", "major"),
    "graduation_year": ("nam tot nghiep", "graduation year", "grad year"),
    "organization": ("cong ty", "don vi", "to chuc", "ngan hang", "company", "organization"),
    "job_title": ("chuc vu", "vi tri", "nghe nghiep", "job title", "position", "chuc danh"),
    "source": ("nguon", "source", "kenh"),
    "tags": ("tag", "tags", "nhan", "nhom"),
    "note": ("ghi chu", "note", "notes"),
}


def _plain(text: str) -> str:
    s = unicodedata.normalize("NFKD", str(text or "")).replace("đ", "d").replace("Đ", "D")
    s = "".join(ch for ch in s if not unicodedata.combining(ch))
    return re.sub(r"[^a-z0-9]+", " ", s.lower()).strip()


def _detect_mapping(headers: list[str]) -> dict[str, str]:
    mapping: dict[str, str] = {}
    used_fields: set[str] = set()
    for header in headers:
        norm = _plain(header)
        if not norm:
            continue
        for field, aliases in FIELD_ALIASES.items():
            if field in used_fields:
                continue
            if norm in aliases or any(norm.startswith(a + " ") for a in aliases):
                mapping[field] = header
                used_fields.add(field)
                break
    return mapping


def _read_rows(file_bytes: bytes, file_name: str) -> tuple[list[str], list[dict[str, str]]]:
    lower = (file_name or "").lower()
    if lower.endswith(".xlsx"):
        import openpyxl

        wb = openpyxl.load_workbook(io.BytesIO(file_bytes), read_only=True, data_only=True)
        ws = wb.active
        rows_iter = ws.iter_rows(values_only=True)
        raw_headers = next(rows_iter, None)
        if not raw_headers:
            return [], []
        headers = [str(h or "").strip() for h in raw_headers]
        rows: list[dict[str, str]] = []
        for idx, values in enumerate(rows_iter):
            if idx >= MAX_IMPORT_ROWS:
                break
            row = {
                headers[i]: ("" if v is None else str(v).strip())
                for i, v in enumerate(values)
                if i < len(headers) and headers[i]
            }
            if any(row.values()):
                rows.append(row)
        wb.close()
        return [h for h in headers if h], rows

    # CSV fallback
    text = None
    for enc in ("utf-8-sig", "utf-8", "cp1258", "latin-1"):
        try:
            text = file_bytes.decode(enc)
            break
        except UnicodeDecodeError:
            continue
    if text is None:
        return [], []
    reader = csv.DictReader(io.StringIO(text))
    headers = [str(h or "").strip() for h in (reader.fieldnames or []) if str(h or "").strip()]
    rows = []
    for idx, raw_row in enumerate(reader):
        if idx >= MAX_IMPORT_ROWS:
            break
        row = {str(k).strip(): str(v or "").strip() for k, v in raw_row.items() if k and str(k).strip()}
        if any(row.values()):
            rows.append(row)
    return headers, rows


def _extract_record(row: dict[str, str], mapping: dict[str, str]) -> dict[str, str]:
    return {field: (row.get(col, "") or "").strip() for field, col in mapping.items() if col}


def _valid_email(value: str) -> str | None:
    email = (value or "").strip().lower()
    if not email:
        return None
    try:
        validate_email(email)
    except ValidationError:
        return None
    return email


def preview_import(
    file_bytes: bytes,
    file_name: str,
    column_map: dict[str, str] | None = None,
) -> dict:
    """Dry-run parse & validate an Excel/CSV file before committing to MarketingContact."""
    headers, rows = _read_rows(file_bytes, file_name)
    if not headers:
        return {"ok": False, "detail": "File trống hoặc không đọc được dòng tiêu đề.", "headers": []}

    detected = _detect_mapping(headers)
    mapping = {**detected, **{k: v for k, v in (column_map or {}).items() if k in FIELD_ALIASES}}

    if not mapping.get("email"):
        return {
            "ok": False,
            "detail": "Không tìm thấy cột Email. Hãy chọn cột Email trong phần ánh xạ cột.",
            "headers": headers,
            "mapping": mapping,
            "total_rows": len(rows),
        }

    seen_in_file: set[str] = set()
    valid_records: list[dict] = []
    duplicate_in_file = 0
    invalid_rows: list[dict] = []

    for row_num, row in enumerate(rows, start=2):
        rec = _extract_record(row, mapping)
        email = _valid_email(rec.get("email", ""))
        if not email:
            if len(invalid_rows) < 25:
                invalid_rows.append(
                    {"row": row_num, "email": rec.get("email", ""), "reason": "Email không hợp lệ"}
                )
            continue
        key = email_key(email)
        if key in seen_in_file:
            duplicate_in_file += 1
            continue
        seen_in_file.add(key)
        rec["email"] = email
        rec["_key"] = key
        valid_records.append(rec)

    existing_map = dict(
        MarketingContact.objects.filter(email_index__in=seen_in_file).values_list("email_index", "status")
    )
    existing_count = len(existing_map)
    suppressed_count = sum(1 for st in existing_map.values() if st != "subscribed")
    new_count = len(valid_records) - existing_count

    return {
        "ok": True,
        "headers": headers,
        "mapping": mapping,
        "total_rows": len(rows),
        "valid_count": len(valid_records),
        "new_count": new_count,
        "existing_count": existing_count,
        "suppressed_count": suppressed_count,
        "duplicate_in_file": duplicate_in_file,
        "invalid_count": len(rows) - len(valid_records) - duplicate_in_file,
        "invalid_samples": invalid_rows,
        "sample_rows": [{k: v for k, v in r.items() if k != "_key"} for r in valid_records[:10]],
    }


def _get_or_create_tags(names: list[str]) -> list[ContactTag]:
    tags: list[ContactTag] = []
    seen: set[str] = set()
    for raw in names:
        clean = raw.strip()[:80]
        if not clean:
            continue
        low = clean.lower()
        if low in seen:
            continue
        seen.add(low)
        tag = ContactTag.objects.filter(name__iexact=clean).first()
        if tag is None:
            tag = ContactTag.objects.create(name=clean)
        tags.append(tag)
    return tags


def commit_import(
    *,
    file_bytes: bytes,
    file_name: str,
    uploaded_by=None,
    target_list: AudienceList | None = None,
    default_tag_names: list[str] | None = None,
    source: str = "",
    column_map: dict[str, str] | None = None,
    update_existing: bool = True,
) -> ContactImportBatch:
    """Import Excel/CSV rows into MarketingContact, deduplicating by email and linking Learners."""
    headers, rows = _read_rows(file_bytes, file_name)
    detected = _detect_mapping(headers)
    mapping = {**detected, **{k: v for k, v in (column_map or {}).items() if k in FIELD_ALIASES}}
    if not mapping.get("email"):
        raise ValueError("Thiếu cột Email trong file import.")

    default_tags = _get_or_create_tags(default_tag_names or [])

    seen_in_file: set[str] = set()
    valid_records: list[dict] = []
    invalid_samples: list[dict] = []
    invalid_count = 0
    skipped_count = 0

    for row_num, row in enumerate(rows, start=2):
        rec = _extract_record(row, mapping)
        email = _valid_email(rec.get("email", ""))
        if not email:
            invalid_count += 1
            if len(invalid_samples) < 25:
                invalid_samples.append(
                    {"row": row_num, "email": rec.get("email", ""), "reason": "Email không hợp lệ"}
                )
            continue
        key = email_key(email)
        if key in seen_in_file:
            skipped_count += 1
            continue
        seen_in_file.add(key)
        rec["email"] = email
        rec["_key"] = key
        valid_records.append(rec)

    existing_contacts = {
        c.email_index: c for c in MarketingContact.objects.filter(email_index__in=seen_in_file)
    }
    learner_by_email = {
        lr.email_index: lr for lr in Learner.objects.filter(email_index__in=seen_in_file)
    }

    created_count = 0
    updated_count = 0
    updatable_fields = (
        "full_name",
        "phone",
        "area",
        "university",
        "major",
        "graduation_year",
        "organization",
        "job_title",
        "source",
        "note",
    )

    with transaction.atomic():
        for rec in valid_records:
            key = rec["_key"]
            row_tag_names = [t.strip() for t in re.split(r"[,;]", rec.get("tags", "")) if t.strip()]
            row_tags = _get_or_create_tags(row_tag_names) if row_tag_names else []
            all_tags = [*default_tags, *row_tags]

            existing = existing_contacts.get(key)
            if existing is not None:
                if not update_existing:
                    skipped_count += 1
                    continue
                changed = False
                for field in updatable_fields:
                    val = rec.get(field, "")
                    if val and not getattr(existing, field):
                        setattr(existing, field, val[:200] if field != "note" else val)
                        changed = True
                if not existing.learner_id and key in learner_by_email:
                    existing.learner = learner_by_email[key]
                    changed = True
                if changed:
                    existing.save()
                if target_list is not None:
                    existing.lists.add(target_list)
                if all_tags:
                    existing.tags.add(*all_tags)
                updated_count += 1
            else:
                contact = MarketingContact.objects.create(
                    email=rec["email"],
                    full_name=rec.get("full_name", "")[:200],
                    phone=rec.get("phone", "")[:32],
                    area=rec.get("area", "")[:100],
                    university=rec.get("university", "")[:200],
                    major=rec.get("major", "")[:200],
                    graduation_year=rec.get("graduation_year", "")[:10],
                    organization=rec.get("organization", "")[:200],
                    job_title=rec.get("job_title", "")[:160],
                    source=(rec.get("source") or source or "Import Excel")[:160],
                    note=rec.get("note", ""),
                    learner=learner_by_email.get(key),
                )
                if target_list is not None:
                    contact.lists.add(target_list)
                if all_tags:
                    contact.tags.add(*all_tags)
                existing_contacts[key] = contact
                created_count += 1

        batch = ContactImportBatch.objects.create(
            file_name=(file_name or "import.xlsx")[:255],
            uploaded_by=uploaded_by,
            target_list=target_list,
            default_tag_names=[t.name for t in default_tags],
            total_rows=len(rows),
            created_count=created_count,
            updated_count=updated_count,
            skipped_count=skipped_count,
            invalid_count=invalid_count,
            error_samples=invalid_samples,
        )
    return batch

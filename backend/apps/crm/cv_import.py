"""
Read a CV (PDF, Word .docx, Excel .xlsx) into the learner's details, for staff to review before saving.

Every format is first turned into rows of positioned text cells (a sheet's cells, a PDF line cut where
the layout leaves a wide gap, a Word paragraph or table row), then read the same way:

- labels ("Họ và tên:", "5. Số CMND/Căn cước: *", "Email") take the cells after them on the same row,
  or the text after their colon. The section a label sits in counts: the "Họ và tên" of a parent or a
  referee is not the learner's. The first value found wins.
- tables (education, certificates, achievements, family) are read under their header row, each cell
  going to the nearest column heading; a wrapped cell (PDF) joins the row above.
- the bank application form used by partner banks (MSB "Thông tin ứng viên", with its "Trich ngang"
  summary sheet) is read the same way, its summary filling what the form left out.
- free-form CVs: e-mail and phone anywhere, the name at the top, the education / experience / certificate
  sections as text.

Nothing is saved here: `extract` returns proposed values (the API field names of the learner) and the
details that have no field of their own (`details`: schooling, jobs, family…).
"""

from __future__ import annotations

import io
import re
import zipfile
from dataclasses import dataclass, field
from datetime import date, datetime

from .lists import plain

MAX_BYTES = 10 * 1024 * 1024
OLE = b"\xd0\xcf\x11\xe0"  # .doc / .xls of Office 97-2003


# File kind -> the extension it is kept under.
EXTENSIONS = {"pdf": "pdf", "docx": "docx", "xlsx": "xlsx"}


class CvError(ValueError):
    pass


@dataclass
class Cell:
    x: float  # column (sheet, table) or centre of the text on the line (PDF)
    text: str
    raw_colon: bool = False

    @property
    def key(self) -> str:
        return _label_key(self.text)


Row = list[Cell]


# ---------------------------------------------------------------- file -> rows
def kind_of(data: bytes) -> str:
    if data[:4] == b"%PDF":
        return "pdf"
    if data[:4] == b"PK\x03\x04":
        try:
            names = set(zipfile.ZipFile(io.BytesIO(data)).namelist())
        except zipfile.BadZipFile as exc:
            raise CvError("Tệp bị hỏng, không mở được.") from exc
        if "word/document.xml" in names:
            return "docx"
        if "xl/workbook.xml" in names:
            return "xlsx"
    if data[:4] == OLE:
        raise CvError("Tệp Word / Excel đời cũ (.doc, .xls): mở và lưu lại thành .docx / .xlsx hoặc PDF.")
    raise CvError("Chỉ nhận CV dạng PDF, Word (.docx) hoặc Excel (.xlsx).")


def _cell_text(value) -> str:
    if value is None:
        return ""
    if isinstance(value, datetime):
        return value.strftime("%d/%m/%Y")
    if isinstance(value, date):
        return value.strftime("%d/%m/%Y")
    if isinstance(value, float):
        return str(int(value)) if value.is_integer() else str(value)
    text = str(value).strip()
    return "" if text.startswith("#") and text.endswith("!") else text  # #VALUE!, #REF!…


def _xlsx_rows(data: bytes) -> tuple[list[Row], dict[str, str]]:
    """The form's rows (sheets of a reasonable size) and the summary row of a "Trich ngang" sheet."""
    import warnings

    import openpyxl

    with warnings.catch_warnings():
        warnings.simplefilter("ignore")  # data validation extensions
        book = openpyxl.load_workbook(io.BytesIO(data), data_only=True)
    rows: list[Row] = []
    summary: dict[str, str] = {}
    for sheet in book.worksheets:
        name = plain(sheet.title)
        if name in ("trich ngang", "tom tat", "summary") and sheet.max_row >= 2:
            heads = [_cell_text(c.value) for c in sheet[1]]
            values = [_cell_text(c.value) for c in sheet[2]]
            summary = {plain(h): v for h, v in zip(heads, values, strict=False) if h and v}
            continue
        if name.startswith("danh muc") or sheet.max_row > 2000:
            continue  # pick lists of the form
        for line in sheet.iter_rows():
            cells = [Cell(c.column, t) for c in line if (t := _cell_text(c.value))]
            if cells:
                rows.append(cells)
        rows.append([])  # sheet break
    return rows, summary


_GAP = re.compile(r"\S+(?: \S+)*")


def _pdf_rows(data: bytes) -> list[Row]:
    import logging

    import pypdf

    logging.getLogger("pypdf").setLevel(logging.ERROR)
    try:
        reader = pypdf.PdfReader(io.BytesIO(data))
        pages = [p.extract_text(extraction_mode="layout") or "" for p in reader.pages[:10]]
    except Exception as exc:  # noqa: BLE001 - any broken PDF
        raise CvError("Không đọc được tệp PDF.") from exc
    # Running headers / footers (form code, "Trang 1/5", rules) repeat on every page: left out.
    from collections import Counter

    def shape(line: str) -> str:
        return re.sub(r"\d+", "#", " ".join(line.split()))  # "Trang 1/5" and "Trang 2/5" alike

    lines = [{shape(ln) for ln in page.splitlines() if ln.strip()} for page in pages]
    repeated = Counter(ln for page in lines for ln in page)
    rows: list[Row] = []
    for page in pages:
        for line in page.splitlines():
            flat = " ".join(line.split())
            if not flat or (len(pages) > 1 and repeated[shape(flat)] > 1 and re.search(r"[^\W\d_]{3}", flat)):
                continue
            cells = [
                Cell(m.start() + len(m.group()) / 2, m.group())
                for m in _GAP.finditer(line)
                if not re.fullmatch(r"_+|Trang \d+/\d+|Page \d+( of \d+)?", m.group())
            ]
            if cells:
                rows.append(cells)
    if sum(len(c.text) for r in rows for c in r) < 40:
        raise CvError("PDF dạng ảnh scan: không có chữ để đọc. Nhập tay hoặc dùng bản PDF / Word gốc.")
    return rows


_W = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"


def _docx_text(node) -> str:
    parts = []
    for el in node.iter():
        if el.tag == f"{_W}t" and el.text:
            parts.append(el.text)
        elif el.tag in (f"{_W}tab",):
            parts.append("\t")
        elif el.tag in (f"{_W}br", f"{_W}cr"):
            parts.append("\n")
    return "".join(parts)


def _docx_rows(data: bytes) -> list[Row]:
    from defusedxml import ElementTree

    with zipfile.ZipFile(io.BytesIO(data)) as z:
        root = ElementTree.fromstring(z.read("word/document.xml"))  # no entities, no external refs
    body = root.find(f"{_W}body")
    rows: list[Row] = []

    def paragraph(p):
        for line in _docx_text(p).split("\n"):
            cells = [Cell(i * 20.0, t.strip()) for i, t in enumerate(line.split("\t")) if t.strip()]
            if cells:
                rows.append(cells)

    def table(tbl):
        for tr in tbl.iter(f"{_W}tr"):
            texts = [" ".join(_docx_text(tc).split()) for tc in tr.findall(f"{_W}tc")]
            cells = [Cell(i * 20.0, t) for i, t in enumerate(texts) if t]
            if cells:
                rows.append(cells)

    for child in list(body) if body is not None else []:
        if child.tag == f"{_W}p":
            paragraph(child)
        elif child.tag == f"{_W}tbl":
            table(child)
    return rows


# ---------------------------------------------------------------- labels
def _label_key(text: str) -> str:
    """The label part of a cell: "5. Số CMND/Căn cước: *" -> "so cmnd can cuoc", "Email: x" -> "email"."""
    head, colon, _ = text.partition(":")
    key = plain(head if colon and len(head) <= 70 else text)
    key = re.sub(r"^position applied for\s*", "", key)
    return re.sub(r"^(?:\d{1,2}|[ivx]{1,4})\s+", "", key)


# (field, pattern on the plain label text): the learner's own details
LABELS = [
    ("full_name", r"(ho va ten|ho ten|ten ung vien|ho va ten ung vien|full name|name)$"),
    ("birth_date", r"(ngay sinh|ngay thang nam sinh|sinh ngay|date of birth|dob|birthday)$"),
    ("birth_place", r"(noi sinh|place of birth)$"),
    ("gender", r"(gioi tinh|gender|sex)$"),
    ("citizen_id", r"(so )?(cmnd|cccd|can cuoc|the cc|cmt|chung minh nhan dan|so dinh danh|id card)\b.*"),
    ("issued_date", r"ngay cap$"),
    ("issued_place", r"noi cap$"),
    ("phone", r"(dien thoai( di dong)?|so dien thoai|sdt|so dt|di dong|phone|mobile|tel|hotline)$"),
    ("email", r"(e ?mail|thu dien tu)$"),
    ("marital_status", r"(tinh trang hon nhan|hon nhan|marital status)$"),
    ("height_weight", r"chieu cao.*"),
    ("permanent_address", r"(ho khau thuong tru|thuong tru|dia chi thuong tru|que quan|ho khau)$"),
    (
        "current_residence",
        r"(noi o hien tai|cho o hien tai|cho o hien nay|noi o hien nay|dia chi hien tai|"
        r"dia chi lien he|dia chi lien lac|dia chi|address)$",
    ),
    ("desired_position", r"(vi tri ung tuyen|vi tri du tuyen|vi tri mong muon|vi tri)( uu tien \d)?$"),
    ("source_channel", r"biet thong tin tuyen dung.*"),
    ("desired_location", r"(dia diem lam viec mong muon|noi lam viec mong muon|dia diem lam viec)$"),
    ("expected_salary", r"(thu nhap mong muon|muc luong mong muon|luong mong muon|muc luong de nghi)$"),
    ("bank_years", r"so nam kinh nghiem trong linh vuc ngan hang$"),
    ("other_years", r"so nam kinh nghiem trong linh vuc khac$"),
    ("major", r"(chuyen nganh|nganh hoc|major)$"),
    ("university", r"(truong|ten truong|truong dao tao|university)$"),
    ("graduation_year", r"(nam tot nghiep|tot nghiep nam)$"),
    ("education_level", r"(trinh do|trinh do hoc van|bang cap|trinh do dao tao)$"),
]
# Parts of an address after its label (the bank form): province, district, ward.
ADDRESS_PARTS = [
    ("province", r"tinh ?thanh pho$|tinh thanh$|tinh$"),
    ("district", r"quan ?huyen$"),
    ("ward", r"xa ?phuong$|phuong ?xa$"),
]
# One job of the bank form.
JOB_LABELS = [
    ("company", r"ten cong ty$|ten don vi$|cong ty$"),
    ("salary", r"muc luong$"),
    ("time", r"thoi gian lam viec$"),
    ("from_month", r"tu thang$"),
    ("to_month", r"den thang$"),
    ("year", r"nam$"),  # "Năm:" (with its colon: "Nam" alone is a gender)
    ("title", r"vi tri lam viec$|chuc vu$|chuc danh$"),
    ("address", r"dia chi$"),
    ("description", r"mo ta cong viec$"),
]
SECTIONS = [
    ("personal", r"thong tin ca nhan|personal|thong tin lien he|lien he$|contact"),
    ("education", r"qua trinh dao tao|hoc van|trinh do hoc van|education"),
    ("work", r"kinh nghiem lam viec|qua trinh cong tac|kinh nghiem|work experience|experience"),
    ("skills", r"pham chat|ky nang|skills"),
    ("certificates", r"chung chi|certificates?|giai thuong|thanh tich"),
    ("family", r"thong tin gia dinh|gia dinh|family"),
    ("reference", r"tham van|nguoi tham khao|tham chieu|references?"),
    ("objective", r"muc tieu|objective|career goal"),
    ("end", r"cam ket|cam doan|loi cam ket"),
]
# Simple fields are only taken in these sections (a parent's phone is not the learner's).
OWN_SECTIONS = {None, "personal", "objective"}
SECTION_FIELDS = {
    "work": {"bank_years", "other_years", "desired_position", "expected_salary", "desired_location"},
    "education": {"major", "university", "graduation_year", "education_level"},
}
TABLES = [
    ("education", ("ten truong",), ("chuyen nganh", "trinh do", "xep loai")),
    ("certificates", ("chung chi", "ten khoa hoc"), ("noi cap", "truong dao tao", "diem")),
    ("achievements", ("thanh tich",), ("noi cong nhan", "truong dao tao")),
    ("family", ("quan he",), ("ho va ten", "ho ten", "nam sinh")),
]
COLUMNS = {
    "from": r"tu thang|tu nam|from",
    "to": r"den thang|den nam|to$",
    "issuer": r"noi cap|truong dao tao|noi cong nhan",
    "school": r"ten truong|truong",
    "major": r"chuyen nganh",
    "level": r"trinh do",
    "mode": r"hinh thuc",
    "grade": r"xep loai|^xep$",
    "name": r"ten khoa hoc|chung chi|thanh tich|ho va ten|ho ten",
    "relation": r"quan he",
    "born": r"nam sinh",
    "job": r"nghe nghiep",
    "phone": r"dien thoai",
    "address": r"dia chi",
}


def _match(patterns, cell: Cell) -> str | None:
    key = cell.key
    if not key or len(key) > 70:
        return None
    for name, pattern in patterns:
        if re.match(pattern, key):
            if name == "year" and not cell.text.rstrip(" *").endswith(":"):
                return None
            return name
    return None


def _is_label(cell: Cell) -> bool:
    text = cell.text.rstrip()
    if text.endswith(("*", ":")) and len(cell.key) <= 70:
        return True
    return bool(_match(LABELS, cell) or _match(ADDRESS_PARTS, cell) or _match(JOB_LABELS, cell))


def _section(row: Row) -> str | None:
    if not row or len(row) > 3:
        return None
    first = row[0]
    key = plain(first.text)
    roman = re.match(r"^(?:[ivx]{1,4}|[a-e])\s+(.*)", key)
    upper = first.text.isupper() and len(first.text) > 4
    if not (roman or upper or first.text.rstrip().endswith(":")):
        return None
    text = roman.group(1) if roman else key
    if len(text) > 80:
        return None
    for name, pattern in SECTIONS:
        if re.search(pattern, text):
            return name
    return None


# ---------------------------------------------------------------- values
def _clean(text: str) -> str:
    return " ".join(text.replace("*", " ").split()).strip(" :;-–,")


def _after_colon(cell: Cell) -> str:
    """The value written in the label's own cell ("Email: a@b.vn")."""
    if ":" not in cell.text:
        return ""
    return _clean(cell.text.split(":", 1)[1])


def _date(parts: list[str]) -> str:
    """dd/mm/yyyy from "16/11/2004", "16-11-2004", "2004-11-16" or the three boxes of the form."""
    text = " ".join(parts).strip()
    numbers = re.findall(r"\d+", text)
    if len(numbers) >= 3:
        a, b, c = (int(n) for n in numbers[:3])
        day, month, year = (c, b, a) if a > 31 else (a, b, c)
        if year < 100:
            year += 1900 if year > 30 else 2000
        try:
            return date(year, month, day).strftime("%d/%m/%Y")
        except ValueError:
            return ""
    return ""


def _phone(text: str) -> str:
    digits = re.sub(r"\D", "", text)
    if digits.startswith("84") and len(digits) == 11:
        digits = "0" + digits[2:]
    if len(digits) == 9 and digits[0] in "35789":
        digits = "0" + digits  # a sheet number without its leading 0
    return digits if len(digits) == 10 and digits.startswith("0") else ""


def _citizen_id(text: str) -> str:
    digits = re.sub(r"\D", "", text)
    if len(digits) == 11:
        digits = "0" + digits  # a sheet number without its leading 0
    return digits if len(digits) in (9, 12) else ""


EMAIL = re.compile(r"[\w.+-]+@[\w-]+(?:\.[\w-]+)+")
PHONE = re.compile(r"(?:\+?84|0)(?:[\s.-]?\d){9}\b")
YEAR = re.compile(r"\b(19[5-9]\d|20[0-4]\d)\b")


@dataclass
class Found:
    fields: dict[str, str] = field(default_factory=dict)
    address: dict[str, dict[str, str]] = field(default_factory=dict)
    tables: dict[str, list[dict]] = field(default_factory=dict)
    jobs: list[dict] = field(default_factory=list)
    sections: dict[str, list[str]] = field(default_factory=dict)
    extra: dict[str, str] = field(default_factory=dict)

    def put(self, name: str, value: str) -> None:
        value = _clean(value)
        if value == "0" and name not in ("bank_years", "other_years"):
            value = ""  # an empty formula cell of the form
        if value and not self.fields.get(name):
            self.fields[name] = value


def _read_table(rows: list[Row], start: int, kind: str, found: Found) -> int:
    """Rows of the table whose header is rows[start] into `found`; returns the index after it."""
    header = []
    for cell in rows[start]:
        key = plain(cell.text)
        for col, pattern in COLUMNS.items():
            if re.search(pattern, key):
                header.append((cell.x, col))
                break
    records: list[dict] = []
    i = start + 1
    while i < len(rows):
        row = rows[i]
        if not row:
            i += 1
            if records:
                break
            continue
        first = plain(row[0].text)
        if (
            _section(row)
            or _table_kind(row)
            or any(_is_label(c) for c in row if not re.fullmatch(r"\d{1,2}", c.text))
        ):
            break
        numbered = re.fullmatch(r"\d{1,2}", first) is not None
        # "2. Các khóa đào tạo…": the next part of the form, not a wrapped cell.
        if not numbered and any(re.match(r"\d{1,2}\.\s*\S", c.text) or len(c.text) > 60 for c in row):
            break
        cells = row[1:] if numbered else row
        if numbered:
            records.append({})
        elif not records:
            i += 1  # the second line of a header
            if i - start > 3:
                break
            continue
        target = records[-1]
        for cell in cells:
            col = min(header, key=lambda h: abs(h[0] - cell.x))[1] if header else "name"
            target[col] = f"{target[col]} {cell.text}".strip() if col in target else cell.text
        i += 1
    found.tables.setdefault(kind, []).extend(r for r in records if any(v.strip() for v in r.values()))
    return i


def _table_kind(row: Row) -> str | None:
    if len(row) < 3:
        return None
    keys = " | ".join(plain(c.text) for c in row)
    for kind, must, any_of in TABLES:
        if any(m in keys for m in must) and any(a in keys for a in any_of):
            return kind
    return None


def _read(rows: list[Row]) -> Found:
    found = Found()
    section: str | None = None
    address_of: str | None = None
    job: dict | None = None
    i = 0
    while i < len(rows):
        row = rows[i]
        if not row:
            i += 1
            continue
        kind = _table_kind(row)
        if kind:
            i = _read_table(rows, i, kind, found)
            continue
        heading = _section(row)
        if heading:
            section, address_of = heading, None
            if heading != "work":
                job = None
            found.sections.setdefault(heading, [])
            # A heading may carry its value ("Kinh nghiệm: 2 năm") – kept as section text.
            i += 1
            continue
        if section in ("skills", "objective", "certificates", "education", "work", "family", "reference"):
            line = " ".join(c.text for c in row)
            found.sections.setdefault(section, []).append(line)

        j = 0
        while j < len(row):
            cell = row[j]
            name = _match(JOB_LABELS, cell) if section == "work" else None
            if name is None:
                name = _match(LABELS, cell)
                part = _match(ADDRESS_PARTS, cell) if name is None else None
            else:
                part = None
            if name is None and part is None:
                j += 1
                continue
            values, k = [], j + 1
            while k < len(row) and not _is_label(row[k]):
                values.append(row[k].text)
                k += 1
            if not values and (own := _after_colon(cell)):
                values = [own]
            text = " ".join(values)

            if section == "work" and name in dict(JOB_LABELS):
                if name == "company":
                    job = {"company": _clean(text)}
                    found.jobs.append(job)
                elif job is not None:
                    if name in ("from_month", "to_month"):
                        job["_last"] = name
                        job[name] = _clean(text)
                    elif name == "year":
                        last = job.get("_last", "from_month")
                        job[last.replace("month", "year")] = _clean(text)
                    elif name != "time":
                        job[name] = _clean(text)
            elif part is not None:
                if address_of and text:
                    found.address.setdefault(address_of, {})[part] = _clean(text)
            elif name in ("permanent_address", "current_residence") and section in OWN_SECTIONS:
                address_of = name
                if text:
                    found.address.setdefault(name, {}).setdefault("street", _clean(text))
            elif section in OWN_SECTIONS or name in SECTION_FIELDS.get(section or "", ()):
                if name == "birth_date" or name == "issued_date":
                    value = _date(values)
                elif name == "desired_position" and found.fields.get(name) and _clean(text) not in ("", "0"):
                    found.fields[name] = f"{found.fields[name]} / {_clean(text)}"
                    value = ""
                else:
                    value = text
                found.put(name, value)
            j = max(k, j + 1)
        i += 1
    return found


# ---------------------------------------------------------------- proposed values
# Bank form / CV wording -> the CRM list "Trình độ".
LEVELS = [
    (r"tien si|thac si|cao hoc|nghien cuu sinh|master|phd|doctor", "Cao học"),
    (r"dai hoc|cu nhan|ky su|bac si|bachelor|university|hoc vien", "Đại học"),
    (r"cao dang|college", "Cao đẳng"),
    (r"trung cap|day nghe|vocational", "Trung cấp"),
]
# Provinces merged on 1 July 2025 (Nghị quyết 202/2025/QH15): old name -> the province it joined.
MERGED_PROVINCES = {
    "ha giang": "Tuyên Quang",
    "yen bai": "Lào Cai",
    "bac kan": "Thái Nguyên",
    "vinh phuc": "Phú Thọ",
    "hoa binh": "Phú Thọ",
    "bac giang": "Bắc Ninh",
    "thai binh": "Hưng Yên",
    "hai duong": "Hải Phòng",
    "ha nam": "Ninh Bình",
    "nam dinh": "Ninh Bình",
    "quang binh": "Quảng Trị",
    "quang nam": "Đà Nẵng",
    "kon tum": "Quảng Ngãi",
    "binh dinh": "Gia Lai",
    "ninh thuan": "Khánh Hòa",
    "dak nong": "Lâm Đồng",
    "binh thuan": "Lâm Đồng",
    "phu yen": "Đắk Lắk",
    "binh duong": "TP. Hồ Chí Minh",
    "ba ria vung tau": "TP. Hồ Chí Minh",
    "vung tau": "TP. Hồ Chí Minh",
    "binh phuoc": "Đồng Nai",
    "long an": "Tây Ninh",
    "soc trang": "Cần Thơ",
    "hau giang": "Cần Thơ",
    "ben tre": "Vĩnh Long",
    "tra vinh": "Vĩnh Long",
    "tien giang": "Đồng Tháp",
    "bac lieu": "Cà Mau",
    "kien giang": "An Giang",
    "thua thien hue": "Huế",
    "tp hue": "Huế",
}


def _level(text: str) -> str:
    key = plain(text)
    for pattern, level in LEVELS:
        if re.search(pattern, key):
            return level
    return ""


def province(text: str, provinces: list[str]) -> str:
    """Today's province (one of 34) a place names, by its last words: "Nam Trực, Nam Định" -> Ninh Bình."""
    key = plain(text)
    if not key:
        return ""
    by_key = {plain(p): p for p in provinces}
    by_key.update({"hcm": "TP. Hồ Chí Minh", "tp hcm": "TP. Hồ Chí Minh", "ho chi minh": "TP. Hồ Chí Minh"})
    candidates = {**{k: v for k, v in MERGED_PROVINCES.items()}, **by_key}
    best, at = "", -1
    for name, value in candidates.items():
        for m in re.finditer(rf"(?:^| ){re.escape(name)}(?: |$)", key):
            if m.start() > at and value in provinces:
                best, at = value, m.start()
    return best


def _address(parts: dict[str, str]) -> str:
    street = plain(parts.get("street", ""))
    # "Nam Trực, Nam Định" + ward "Xã Hồng Quang": the street names the area, the ward goes first.
    area_only = street and any(
        plain(parts.get(k, "")) and plain(parts[k]) in street for k in ("district", "province")
    )
    keys = (
        ("ward", "street", "district", "province")
        if area_only
        else ("street", "ward", "district", "province")
    )
    seen, out = set(), []
    for key in keys:
        value = parts.get(key, "")
        if key != "street" and street and plain(value) in street:
            continue  # already written in the street line
        if value and plain(value) not in seen and not any(plain(value) in s for s in seen):
            seen.add(plain(value))
            out.append(value)
    return ", ".join(out)


def _money(text: str) -> str:
    text = re.sub(r"\s*(vnd|vnđ|usd)$", "", text.strip(), flags=re.IGNORECASE).strip()
    if plain(text) in ("", "0"):
        return ""
    digits = re.sub(r"[^\d]", "", text)
    if digits and len(digits) >= 6 and re.fullmatch(r"[\d.,\s]+(vnd|vnđ|đ|d)?", text.strip().lower()):
        return f"{int(digits):,}".replace(",", ".") + " đ"
    return text


def _period(record: dict) -> str:
    a, b = _clean(record.get("from", "")), _clean(record.get("to", ""))
    return f"{a} – {b}" if a or b else ""


def _summary(found: Found, summary: dict[str, str]) -> None:
    """The "Trich ngang" sheet of the bank form: fills what the form's cells did not give."""
    if not summary:
        return
    pick = {
        "full_name": ("ho va ten ung vien", "ho va ten"),
        "gender": ("gioi tinh",),
        "email": ("email",),
        "phone": ("dien thoai di dong", "dien thoai"),
        "citizen_id": ("so cmnd", "so cccd", "so cmnd cccd"),
        "university": ("ten truong",),
        "major": ("chuyen nganh 1", "chuyen nganh"),
        "desired_location": ("dia diem lam viec mong muon",),
        "expected_salary": ("thu nhap mong muon",),
        "bank_years": ("so nam kinh nghiem trong linh vuc ngan hang",),
        "source_channel": ("nguon",),
    }
    for name, keys in pick.items():
        for key in keys:
            if summary.get(key):
                found.put(name, summary[key])
                break
    if not found.fields.get("birth_date") and summary.get("ngay sinh ung vien"):
        found.put("birth_date", _date([summary["ngay sinh ung vien"]]))
    if summary.get("loai hinh dao tao 1"):
        found.extra.setdefault("level_text", summary["loai hinh dao tao 1"])
    if summary.get("thoi gian hoc van 1"):
        found.extra.setdefault("school_period", summary["thoi gian hoc van 1"])
    positions = [summary.get(k, "") for k in ("vi tri ung tuyen uu tien 1", "vi tri ung tuyen uu tien 2")]
    positions = [p for p in positions if p.strip() not in ("", "0")]
    if positions:
        found.put("desired_position", " / ".join(positions))
    if summary.get("kinh nghiem lam viec"):
        found.extra.setdefault("work_summary", summary["kinh nghiem lam viec"].lstrip("'"))
    certificates = summary.get("chung chi", "").strip(" |")
    if certificates:
        found.extra.setdefault("certificates", certificates)
    for key, name in (("noi o hien tai", "current_residence"), ("ho khau thuong tru", "permanent_address")):
        if summary.get(key) and name not in found.address:
            found.address[name] = {"street": summary[key]}


def _free_form(found: Found, rows: list[Row]) -> None:
    """A CV that is not a form: contact anywhere at the top, the name as its title, sections as text."""
    own = []
    section = None
    for row in rows:
        heading = _section(row)
        if heading:
            section = heading
        if section in OWN_SECTIONS:
            own.append(" ".join(c.text for c in row))
    text = "\n".join(own)
    if not found.fields.get("email") and (m := EMAIL.search(text)):
        found.put("email", m.group())
    if not found.fields.get("phone"):
        for m in PHONE.finditer(text):
            if phone := _phone(m.group()):
                found.put("phone", phone)
                break
    if not found.fields.get("full_name"):
        for row in rows[:8]:
            line = " ".join(c.text for c in row).strip()
            words = line.split()
            if (
                2 <= len(words) <= 5
                and not re.search(r"[\d@:/]", line)
                and all(w[:1].isupper() for w in words)
                and plain(line) not in ("curriculum vitae", "so yeu ly lich", "thong tin ung vien")
                and not _section(row)
            ):
                found.put("full_name", line.title() if line.isupper() else line)
                break
    if not found.fields.get("birth_date"):
        m = re.search(r"(?:sinh|birth|dob)\D{0,20}(\d{1,2}[/.-]\d{1,2}[/.-]\d{4})", plain_keep_digits(text))
        if m:
            found.put("birth_date", _date([m.group(1)]))
    education = found.sections.get("education", [])
    if education and not found.tables.get("education"):
        school = next(
            (
                ln
                for ln in education
                if re.search(r"dai hoc|hoc vien|truong|university|college|cao dang", plain(ln))
            ),
            "",
        )
        if school:
            found.extra.setdefault("school_line", school)
        for ln in education:
            m = re.search(r"(?:chuyen nganh|nganh)\s*:?\s*(.+)", ln, re.IGNORECASE)
            if m is None:
                m = re.search(r"(?:Chuyên ngành|Ngành)\s*:?\s*(.+)", ln)
            if m:
                found.put("major", m.group(1))
                break


def plain_keep_digits(text: str) -> str:
    """Lower case without accents, keeping / . - between digits (dates)."""
    import unicodedata

    text = text.replace("đ", "d").replace("Đ", "D")
    return unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode().lower()


def extract(data: bytes, provinces: list[str], genders: list[str]) -> dict:
    """{"format", "fields": {learner API field: value}, "details": {...}} read from the file."""
    if len(data) > MAX_BYTES:
        raise CvError("Tệp quá lớn (tối đa 10 MB).")
    kind = kind_of(data)
    summary: dict[str, str] = {}
    if kind == "xlsx":
        rows, summary = _xlsx_rows(data)
    elif kind == "pdf":
        rows = _pdf_rows(data)
    else:
        rows = _docx_rows(data)
    found = _read(rows)
    _summary(found, summary)
    _free_form(found, rows)
    f = found.fields
    out: dict[str, str] = {}

    if f.get("full_name"):
        name = f["full_name"]
        out["fullName"] = name.title() if name.isupper() else name
    if phone := _phone(f.get("phone", "")):
        out["phone"] = phone
    if m := EMAIL.search(f.get("email", "")):
        out["email"] = m.group().lower()
    if f.get("birth_date"):
        out["birthDate"] = f["birth_date"]
    gender = {"nam": "Nam", "nu": "Nữ", "male": "Nam", "female": "Nữ", "khac": "Khác"}.get(
        plain(f.get("gender", ""))
    )
    if gender and gender in genders:
        out["gender"] = gender
    if citizen := _citizen_id(f.get("citizen_id", "")):
        out["citizenId"] = citizen
    if f.get("issued_date"):
        out["issuedDate"] = f["issued_date"]
    for name, api in (
        ("issued_place", "issuedPlace"),
        ("birth_place", "birthPlace"),
        ("marital_status", "maritalStatus"),
        ("desired_position", "desiredPosition"),
        ("desired_location", "desiredLocation"),
    ):
        if f.get(name):
            out[api] = f[name]
    if f.get("expected_salary"):
        out["expectedSalary"] = _money(f["expected_salary"])
    for name, api in (("permanent_address", "permanentAddress"), ("current_residence", "currentResidence")):
        if found.address.get(name):
            out[api] = _address(found.address[name])
    place = found.address.get("current_residence") or found.address.get("permanent_address") or {}
    area = province(place.get("province", "") or _address(place), provinces)
    if area:
        out["area"] = area

    # Schooling: the first row of the table is the highest degree.
    schools = found.tables.get("education", [])
    first = schools[0] if schools else {}
    level = _level(
        first.get("level", "") or found.extra.get("level_text", "") or f.get("education_level", "")
    )
    if not level and (first.get("school") or found.extra.get("school_line")):
        level = _level(first.get("school", "") or found.extra.get("school_line", ""))
    if level:
        out["educationLevel"] = level
    university = first.get("school") or f.get("university") or ""
    if university:
        out["university"] = _clean(university)
    major = first.get("major") or f.get("major") or ""
    if major:
        out["major"] = _clean(major)
    years = YEAR.findall(
        first.get("to", "") or found.extra.get("school_period", "") or f.get("graduation_year", "")
    )
    if years:
        out["graduationYear"] = years[-1]

    # The person to call: a parent or spouse with a phone, from the family table.
    family = found.tables.get("family", [])
    order = ("bo", "ba", "cha", "me", "ma", "vo", "chong")
    with_phone = [m for m in family if _phone(m.get("phone", ""))]
    with_phone.sort(
        key=lambda m: next((i for i, r in enumerate(order) if plain(m.get("relation", "")) == r), 9)
    )
    if with_phone:
        contact = with_phone[0]
        out["contactPersonName"] = _clean(contact.get("name", ""))
        out["contactPersonPhone"] = _phone(contact["phone"])
        out["contactRelation"] = _clean(contact.get("relation", ""))

    # Experience and certificates as text, one line each.
    lines = []
    if f.get("bank_years"):
        lines.append(f"Kinh nghiệm ngân hàng: {f['bank_years']}")
    if f.get("other_years"):
        lines.append(f"Kinh nghiệm lĩnh vực khác: {f['other_years']}")
    for job in found.jobs:
        if not job.get("company"):
            continue
        when = " – ".join(
            x
            for x in (
                "/".join(p for p in (job.get("from_month", ""), job.get("from_year", "")) if p),
                "/".join(p for p in (job.get("to_month", ""), job.get("to_year", "")) if p),
            )
            if x
        )
        head = ", ".join(x for x in (job.get("title", ""), job["company"]) if x)
        lines.append(f"{when}: {head}" if when else head)
    if len(lines) <= (1 if f.get("bank_years") else 0) and found.extra.get("work_summary"):
        lines.append(found.extra["work_summary"])
    if not found.jobs and found.sections.get("work"):
        lines.extend(found.sections["work"][:15])
    if lines:
        out["workExperience"] = "\n".join(lines)
    certificates = [
        _clean(
            " – ".join(x for x in (_clean(c.get("name", "")), _clean(c.get("issuer", "")), _period(c)) if x)
        )
        for c in found.tables.get("certificates", [])
    ]
    certificates = [c for c in certificates if c]
    if not certificates and found.extra.get("certificates"):
        certificates = [found.extra["certificates"]]
    if not certificates and found.sections.get("certificates"):
        certificates = found.sections["certificates"][:10]
    if certificates:
        out["certificates"] = "\n".join(certificates)

    details = {
        "format": "Mẫu thông tin ứng viên ngân hàng" if summary or "family" in found.tables else "CV",
        "heightWeight": _clean(f.get("height_weight", "")),
        "sourceChannel": f.get("source_channel", ""),
        "education": [{k: _clean(v) for k, v in r.items()} for r in schools],
        "certificates": [{k: _clean(v) for k, v in r.items()} for r in found.tables.get("certificates", [])],
        "achievements": [{k: _clean(v) for k, v in r.items()} for r in found.tables.get("achievements", [])],
        "jobs": [
            {k: (_money(v) if k == "salary" else v) for k, v in j.items() if not k.startswith("_")}
            for j in found.jobs
            if j.get("company")
        ],
        "family": [{k: _clean(v) for k, v in r.items()} for r in family],
        "skills": found.sections.get("skills", [])[:20],
        "objective": found.sections.get("objective", [])[:10],
    }
    details = {k: v for k, v in details.items() if v}
    return {"format": kind, "fields": {k: v for k, v in out.items() if v}, "details": details}

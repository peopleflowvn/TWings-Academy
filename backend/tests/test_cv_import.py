"""
CV import (apps.crm.cv_import): a CV uploaded on the learner page is kept privately and read into the
learner's details for staff to review. Made-up CVs only: the real samples are personal data.
"""

import io
import zipfile

import openpyxl
import pytest
from django.core.files.uploadedfile import SimpleUploadedFile

from apps.accounts.rbac import Role
from apps.crm.cv_import import CvError, extract, kind_of, province
from apps.crm.lists import GENDERS, PROVINCES
from apps.crm.models import Learner, Order

pytestmark = pytest.mark.django_db


def _bank_form() -> bytes:
    """The bank application form ("Thông tin ứng viên"): labels in one column, values further right."""
    book = openpyxl.Workbook()
    ws = book.active
    ws.title = "Thong tin ung vien"
    cells = {
        "C14": "1. Vị trị ứng tuyển (Ưu tiên 1): *",
        "N14": "Giao dịch viên",
        "C16": "2. Vị trị ứng tuyển (Ưu tiên 2):",
        "N16": "Chuyên viên Khách hàng cá nhân",
        "V20": "6. Thu nhập mong muốn:",
        "AC20": 10000000,
        "AI20": "VNĐ",
        "C22": "I. THÔNG TIN CÁ NHÂN",
        "C24": "1. Họ và tên: *",
        "I24": "NGUYỄN VĂN AN",
        "T24": "10. Tình trạng hôn nhân:",
        "AA24": "Độc thân",
        "C26": "2. Ngày sinh: *",
        "I26": "05",
        "L26": "06",
        "O26": "2001",
        "C28": "3. Nơi sinh:",
        "I28": "Nam Định",
        "T28": "12. Hộ khẩu thường trú: *",
        "AA28": "Số 1 Trần Phú",
        "C30": "4. Giới tính: *",
        "I30": "Nam",
        "U30": "Tỉnh/Thành phố: *",
        "AA30": "Nam Định",
        "C32": "5. Số CMND/Căn cước: *",
        "I32": 36201000123,  # a number: its leading 0 is lost
        "U32": "Quận/Huyện: *",
        "AA32": "Nam Trực",
        "C34": "6. Ngày cấp: *",
        "I34": "21",
        "L34": "04",
        "O34": "2021",
        "C36": "7. Nơi cấp: *",
        "I36": "Cục CS QLHC",
        "T36": "13. Nơi ở hiện tại: *",
        "AA36": "12 Lê Lợi",
        "U38": "Tỉnh/Thành phố: *",
        "AA38": "Hà Nội",
        "C38": "8. Điện thoại di động: *",
        "I38": 912345678,
        "C40": "9. Email: *",
        "I40": "An.Nguyen@Example.com",
        "C45": "II. QUÁ TRÌNH ĐÀO TẠO",
        "C47": "TT",
        "E47": "Từ tháng/năm",
        "I47": "Đến tháng/năm",
        "M47": "Tên trường",
        "T47": "Chuyên ngành",
        "Z47": "Trình độ đào tạo",
        "AH47": "Xếp loại/hạng",
        "C48": "1",
        "E48": "09/2019",
        "I48": "06/2023",
        "M48": "Đại học Kinh tế Quốc dân",
        "T48": "Tài chính – Ngân hàng",
        "Z48": "Cử nhân/Đại học",
        "AH48": "Khá",
        "C49": "2",
        "C51": "2. Các khóa đào tạo được cấp chứng chỉ chuyên môn tiêu chuẩn",
        "C52": "TT",
        "E52": "Từ tháng/năm",
        "I52": "Đến tháng/năm",
        "M52": "Tên khóa học/Chứng chỉ",
        "Z52": "Trường đào tạo/Nơi cấp",
        "C53": "1",
        "M53": "TOEIC 750",
        "Z53": "IIG Việt Nam",
        "C61": "III. KINH NGHIỆM LÀM VIỆC",
        "C63": "Số năm kinh nghiệm trong lĩnh vực ngân hàng: *",
        "J63": "1 năm",
        "C67": "1. Tên Công ty: *",
        "I67": "Ngân hàng ABC",
        "Z67": "2. Mức lương:",
        "AC67": 9000000,
        "C69": "3. Thời gian làm việc: *",
        "I69": "Từ tháng:",
        "L69": "07",
        "P69": "Năm:",
        "R69": "2023",
        "V69": "Đến tháng:",
        "Y69": "11",
        "AC69": "Năm:",
        "AE69": "2024",
        "C71": "4. Vị trí làm việc: *",
        "I71": "Giao dịch viên",
        "C107": "VII. THÔNG TIN GIA ĐÌNH (Bố, mẹ, vợ/chồng, con) *",
        "C109": "TT",
        "E109": "Họ và tên",
        "L109": "Quan hệ",
        "P109": "Năm sinh",
        "Y109": "Điện thoại",
        "C110": "1",
        "E110": "Nguyễn Văn Bố",
        "L110": "Bố",
        "P110": "1970",
        "Y110": "0909000111",
        "C118": "VIII. THÔNG TIN THAM VẤN",
        "C121": "Họ và tên:",
        "G121": "Người Tham Vấn",
        "C127": "Email:",
        "G127": "referee@example.com",
    }
    for ref, value in cells.items():
        ws[ref] = value
    summary = book.create_sheet("Trich ngang")
    summary.append(["Họ và tên ứng viên", "Nguồn", "Vị trị ứng tuyển (Ưu tiên 1)"])
    summary.append(["Nguyễn Văn An", "Bạn bè giới thiệu", "Giao dịch viên"])
    out = io.BytesIO()
    book.save(out)
    return out.getvalue()


def _docx(paragraphs: list[str]) -> bytes:
    body = "".join(f"<w:p><w:r><w:t>{p}</w:t></w:r></w:p>" for p in paragraphs)
    xml = (
        '<?xml version="1.0" encoding="UTF-8"?>'
        '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
        f"<w:body>{body}</w:body></w:document>"
    )
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w") as z:
        z.writestr("[Content_Types].xml", "<Types/>")
        z.writestr("word/document.xml", xml)
    return out.getvalue()


def _pdf(lines: list[str]) -> bytes:
    """A one-page PDF with these (ASCII) lines."""
    text = "BT /F1 11 Tf 50 780 Td 14 TL " + " ".join(f"({ln}) Tj T*" for ln in lines) + " ET"
    objects = [
        "<< /Type /Catalog /Pages 2 0 R >>",
        "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 842] /Contents 4 0 R "
        "/Resources << /Font << /F1 5 0 R >> >> >>",
        f"<< /Length {len(text)} >>\nstream\n{text}\nendstream",
        "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ]
    out, offsets = b"%PDF-1.4\n", []
    for n, body in enumerate(objects, 1):
        offsets.append(len(out))
        out += f"{n} 0 obj\n{body}\nendobj\n".encode()
    xref = len(out)
    out += f"xref\n0 {len(objects) + 1}\n0000000000 65535 f \n".encode()
    out += "".join(f"{o:010d} 00000 n \n" for o in offsets).encode()
    out += f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF".encode()
    return out


def _read(data: bytes) -> dict:
    return extract(data, PROVINCES, GENDERS)


def test_the_bank_application_form_fills_most_details():
    result = _read(_bank_form())
    f = result["fields"]
    assert f["fullName"] == "Nguyễn Văn An"
    assert (f["phone"], f["email"]) == ("0912345678", "an.nguyen@example.com")
    assert (f["birthDate"], f["gender"], f["birthPlace"]) == ("05/06/2001", "Nam", "Nam Định")
    identity = (f["citizenId"], f["issuedDate"], f["issuedPlace"])
    assert identity == ("036201000123", "21/04/2021", "Cục CS QLHC")
    assert f["maritalStatus"] == "Độc thân"
    assert f["permanentAddress"] == "Số 1 Trần Phú, Nam Trực, Nam Định"
    assert f["currentResidence"] == "12 Lê Lợi, Hà Nội" and f["area"] == "Hà Nội"
    assert f["desiredPosition"] == "Giao dịch viên / Chuyên viên Khách hàng cá nhân"
    assert f["expectedSalary"] == "10.000.000 đ"
    assert (f["educationLevel"], f["university"], f["graduationYear"]) == (
        "Đại học",
        "Đại học Kinh tế Quốc dân",
        "2023",
    )
    assert f["major"] == "Tài chính – Ngân hàng"
    # The parent with a phone is the person to call; the referee's name / e-mail are not the learner's.
    assert (f["contactPersonName"], f["contactPersonPhone"], f["contactRelation"]) == (
        "Nguyễn Văn Bố",
        "0909000111",
        "Bố",
    )
    assert "07/2023 – 11/2024: Giao dịch viên, Ngân hàng ABC" in f["workExperience"]
    assert "Kinh nghiệm ngân hàng: 1 năm" in f["workExperience"]
    assert f["certificates"] == "TOEIC 750 – IIG Việt Nam"
    details = result["details"]
    assert details["sourceChannel"] == "Bạn bè giới thiệu"
    assert details["jobs"][0]["salary"] == "9.000.000 đ"
    assert details["family"][0]["relation"] == "Bố"


def test_a_free_form_word_cv():
    data = _docx(
        [
            "TRẦN THỊ BÌNH",
            "Email: binh.tran@example.com",
            "Điện thoại: 0987 654 321",
            "Ngày sinh: 01/02/1999",
            "Địa chỉ: 5 Hai Bà Trưng, Quận 1, TP. Hồ Chí Minh",
            "HỌC VẤN",
            "2017 - 2021: Đại học Ngân hàng TP.HCM",
            "Chuyên ngành: Tài chính",
            "KINH NGHIỆM LÀM VIỆC",
            "2021 - 2023: Nhân viên tín dụng, Công ty Tài chính X",
            "CHỨNG CHỈ",
            "IELTS 6.5",
        ]
    )
    assert kind_of(data) == "docx"
    f = _read(data)["fields"]
    assert (f["fullName"], f["email"], f["phone"]) == ("Trần Thị Bình", "binh.tran@example.com", "0987654321")
    assert f["birthDate"] == "01/02/1999"
    assert f["currentResidence"] == "5 Hai Bà Trưng, Quận 1, TP. Hồ Chí Minh"
    assert f["area"] == "TP. Hồ Chí Minh"
    assert (f["educationLevel"], f["major"]) == ("Đại học", "Tài chính")
    assert "Nhân viên tín dụng" in f["workExperience"] and f["certificates"] == "IELTS 6.5"


def test_a_pdf_cv():
    data = _pdf(
        ["Ho va ten:     Le Van Cuong", "Email:     cuong@example.com", "So dien thoai:    0912 000 999"]
    )
    f = _read(data)["fields"]
    assert (f["fullName"], f["email"], f["phone"]) == ("Le Van Cuong", "cuong@example.com", "0912000999")


def test_files_that_cannot_be_read():
    with pytest.raises(CvError, match="đời cũ"):
        kind_of(b"\xd0\xcf\x11\xe0" + b"\0" * 100)
    with pytest.raises(CvError, match="PDF, Word"):
        kind_of(b"GIF89a....")
    with pytest.raises(CvError, match="scan"):
        _read(_pdf([]))


def test_old_province_names_give_todays_province():
    assert province("Nam Trực, Nam Định", PROVINCES) == "Ninh Bình"
    assert province("Thủ Dầu Một, Bình Dương", PROVINCES) == "TP. Hồ Chí Minh"
    assert province("Cái Răng, Cần Thơ", PROVINCES) == "Cần Thơ"
    assert province("Không rõ", PROVINCES) == ""


def test_staff_upload_review_and_save(staff_client, course):
    learner = Learner.objects.create(full_name="Nguyễn Văn An", email="an.nguyen@example.com")
    order = Order.objects.create(customer_name="Nguyễn Văn An", course=course, amount=1, learner=learner)
    sales = staff_client(Role.SALES_CRM)
    url = f"/api/v1/staff/learners/{learner.pk}/cv/"
    upload = SimpleUploadedFile("cv.xlsx", _bank_form())
    res = sales.post(url, {"file": upload}, format="multipart")
    assert res.status_code == 200, res.content
    body = res.json()
    assert body["format"] == "xlsx" and body["fields"]["citizenId"] == "036201000123"
    learner.refresh_from_db()
    assert learner.cv_link.startswith("private:cv/") and learner.cv_link.endswith(".xlsx")
    assert not learner.citizen_id  # nothing saved before staff review
    assert order.timeline_activities.filter(title__startswith="Tải lên CV").exists()

    # Staff keep what they reviewed: the learner's own fields.
    fields = body["fields"]
    names = ("citizenId", "issuedDate", "birthPlace", "maritalStatus", "workExperience")
    keep = {k: fields[k] for k in names}
    assert sales.patch(f"/api/v1/staff/learners/{learner.pk}/", keep, format="json").status_code == 200
    learner.refresh_from_db()
    assert learner.citizen_id == "036201000123" and learner.issued_date.isoformat() == "2021-04-21"
    assert learner.birth_place == "Nam Định" and "Ngân hàng ABC" in learner.work_experience

    detail = sales.get(f"/api/v1/staff/learners/{learner.pk}/").json()
    assert detail["hasCv"] and detail["cvDetails"]["family"][0]["relation"] == "Bố"
    listed = sales.get("/api/v1/staff/learners/").json()["results"][0]
    assert "cvDetails" not in listed and "citizenId" not in listed

    # Read the kept CV again; download it.
    assert sales.post(url, {}, format="multipart").json()["fields"]["fullName"] == "Nguyễn Văn An"
    download = sales.get(url)
    assert download.status_code == 200 and b"".join(download.streaming_content)[:2] == b"PK"

    # Who may: reading needs the right to edit learners.
    viewer = staff_client(Role.FINANCE_ACCOUNTANT)
    other = viewer.post(url, {"file": SimpleUploadedFile("cv.xlsx", _bank_form())}, format="multipart")
    assert other.status_code == 403
    old_word = SimpleUploadedFile("cv.doc", b"\xd0\xcf\x11\xe0" + b"\0" * 64)
    bad = sales.post(url, {"file": old_word}, format="multipart")
    assert bad.status_code == 400 and "đời cũ" in bad.json()["detail"]

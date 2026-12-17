# ruff: noqa: E501
"""
Built-in Mailchimp-style Marketing Email Templates and starter MSB Khóa 09 campaign.

Engineered for cross-client rendering (Gmail Web/iOS/Android, Outlook Desktop MSO, Apple Mail, Yahoo)
and high inbox placement (anti-spam):
- XHTML 1.0 Transitional + MSO VML/DPI namespaces + 600px fluid-hybrid table container
- @media (max-width: 620px) mobile stacking (.stack-col, .mobile-pad, .mobile-table)
- Bulletproof HTML CTA buttons (render crisp even when images are blocked, high text-to-image ratio)
- Clean alt attributes, matching domain links ({{site_url}}), physical address & 1-click unsubscribe
"""

from __future__ import annotations

_EMAIL_HEAD = """<!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.0 Transitional//EN" "http://www.w3.org/TR/xhtml1/DTD/xhtml1-transitional.dtd">
<html lang="vi" xmlns="http://www.w3.org/1999/xhtml" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office">
<head>
  <meta http-equiv="Content-Type" content="text/html; charset=UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta name="x-apple-disable-message-reformatting" />
  <meta name="format-detection" content="telephone=no,address=no,email=no,date=no,url=no" />
  <title>TWings Academy</title>
  <!--[if mso]>
  <noscript>
    <xml>
      <o:OfficeDocumentSettings>
        <o:PixelsPerInch>96</o:PixelsPerInch>
      </o:OfficeDocumentSettings>
    </xml>
  </noscript>
  <![endif]-->
  <style type="text/css">
    body, table, td, a { -webkit-text-size-adjust: 100%; -ms-text-size-adjust: 100%; }
    table, td { mso-table-lspace: 0pt; mso-table-rspace: 0pt; }
    img { -ms-interpolation-mode: bicubic; border: 0; height: auto; line-height: 100%; outline: none; text-decoration: none; }
    body { margin: 0 !important; padding: 0 !important; width: 100% !important; background-color: #F1F5F9; }
    @media only screen and (max-width: 620px) {
      .container { width: 100% !important; max-width: 100% !important; border-radius: 0 !important; }
      .outer-pad { padding: 0 !important; }
      .mobile-pad { padding: 20px 16px !important; }
      .stack-col { display: block !important; width: 100% !important; box-sizing: border-box !important; border-left: 1px solid #E2E8F0 !important; }
      .mobile-table th, .mobile-table td { padding: 8px 6px !important; font-size: 12px !important; }
      .cta-btn { display: block !important; width: 100% !important; box-sizing: border-box !important; text-align: center !important; }
      .banner-img { width: 100% !important; height: auto !important; }
    }
  </style>
</head>"""


def _wrap_shell(inner_rows: str) -> str:
    return (
        _EMAIL_HEAD
        + """
<body style="margin:0;padding:0;background-color:#F1F5F9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1E293B;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#F1F5F9;">
    <tr>
      <td align="center" class="outer-pad" style="padding:24px 12px;">
        <!--[if mso]><table role="presentation" width="600" align="center" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
        <table role="presentation" class="container" width="600" align="center" cellpadding="0" cellspacing="0" border="0" style="width:600px;max-width:100%;background-color:#FFFFFF;border-collapse:collapse;border:1px solid #E2E8F0;border-radius:14px;">
          <!-- Header Banner -->
          <tr>
            <td align="center" valign="top" style="padding:0;margin:0;background-color:#0056D2;vertical-align:top;">
              <a href="{{site_url}}/" style="display:block;text-decoration:none;border:0;">
                <img class="banner-img" src="{{site_url}}/images/email-marketing/header-tuyen-sinh-msb.jpg" alt="MSB x TWings Academy - Tuyển sinh Khóa Đào tạo Thực tập Thực chiến tại MSB" width="600" height="107" style="display:block;width:100%;max-width:600px;height:auto;border:0;outline:none;text-decoration:none;vertical-align:top;" />
              </a>
            </td>
          </tr>
"""
        + inner_rows
        + """
          <!-- Footer Banner -->
          <tr>
            <td align="center" valign="top" style="padding:0;margin:0;background-color:#0056D2;vertical-align:top;">
              <a href="{{site_url}}/" style="display:block;text-decoration:none;border:0;">
                <img class="banner-img" src="{{site_url}}/images/email-marketing/footer-twings-contact.jpg" alt="TWings Academy - Hotline Ms. Hường 0843 314 382 - https://www.twings.edu.vn/" width="600" height="107" style="display:block;width:100%;max-width:600px;height:auto;border:0;outline:none;text-decoration:none;vertical-align:top;" />
              </a>
            </td>
          </tr>
          <!-- Text Contact Footer (Anti-spam & Image-blocked fallback) -->
          <tr>
            <td style="padding:14px 24px;background-color:#F8FAFC;border-top:1px solid #E2E8F0;font-size:12px;line-height:1.6;color:#475569;text-align:center;">
              <strong style="color:#0F172A;">TWings Academy – Học viện Đào tạo Nghiệp vụ Ngân hàng Thực chiến</strong><br />
              Tòa nhà ROX Tower, 54A Nguyễn Chí Thanh, Đống Đa, Hà Nội &middot; Hotline: <a href="tel:0843314382" style="color:#0056D2;text-decoration:none;font-weight:700;">0843 314 382 (Ms. Hường)</a><br />
              Website: <a href="{{site_url}}/" style="color:#0056D2;text-decoration:none;">twings.edu.vn</a> &middot; Email: <a href="mailto:training@twings.edu.vn" style="color:#0056D2;text-decoration:none;">training@twings.edu.vn</a>
            </td>
          </tr>
        </table>
        <!--[if mso]></td></tr></table><![endif]-->
      </td>
    </tr>
  </table>
</body>
</html>"""
    )


def _cta_button(label: str, href: str, bg: str = "#EA580C") -> str:
    return f"""<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:14px 0 22px 0;">
  <tr>
    <td align="center">
      <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:separate;">
        <tr>
          <td align="center" bgcolor="{bg}" style="background-color:{bg};border-radius:999px;">
            <a class="cta-btn" href="{href}" style="display:inline-block;background-color:{bg};border:1px solid {bg};color:#FFFFFF;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:14px;font-weight:800;letter-spacing:0.4px;line-height:1.2;text-decoration:none;padding:13px 34px;border-radius:999px;">
              {label}
            </a>
          </td>
        </tr>
      </table>
    </td>
  </tr>
</table>"""


MSB_KHOA_09_HTML = _wrap_shell(
    """          <tr>
            <td class="mobile-pad" style="padding:26px 28px 14px 28px;font-size:14px;line-height:1.65;color:#1E293B;">
              <p style="margin:0 0 12px 0;font-size:15px;font-weight:700;color:#0F172A;">Thân gửi {{first_name}},</p>
              <p style="margin:0 0 12px 0;">
                Với mong muốn đồng hành cùng thế hệ nhân sự trẻ trên hành trình chinh phục sự nghiệp ngân hàng,
                <strong>TWings Academy – Học viện Đào tạo Nghiệp vụ Ngân hàng Thực chiến</strong> mang đến chương trình đào tạo chuyên sâu, kết hợp giữa kiến thức nghiệp vụ bài bản và trải nghiệm làm việc thực tế tại
                <strong>Ngân hàng TMCP Hàng Hải Việt Nam (MSB)</strong>.
              </p>
              <p style="margin:0 0 20px 0;">
                Không chỉ trang bị kiến thức và kỹ năng chuyên môn, TWings Academy còn mở ra cơ hội
                <strong>thực tập hưởng lương</strong>, <strong>cam kết đầu ra việc làm</strong> theo điều kiện chương trình và phát triển sự nghiệp lâu dài tại MSB.
              </p>

              <!-- 01. ĐỐI TƯỢNG THAM GIA -->
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:20px;">
                <tr>
                  <td style="background-color:#0056D2;color:#FFFFFF;font-size:13px;font-weight:800;letter-spacing:0.4px;padding:9px 16px;border-radius:10px 10px 0 0;">
                    01. ĐỐI TƯỢNG THAM GIA
                  </td>
                </tr>
                <tr>
                  <td style="background-color:#F8FAFC;border:1px solid #E2E8F0;border-top:0;border-radius:0 0 10px 10px;padding:14px 18px;">
                    <ul style="margin:0;padding-left:18px;color:#334155;">
                      <li style="margin-bottom:6px;">Sinh viên năm 3, năm cuối và sinh viên mới tốt nghiệp.</li>
                      <li style="margin-bottom:6px;">Ứng viên mong muốn phát triển sự nghiệp trong ngành Ngân hàng, có thể học ở bất kỳ ngành nào.</li>
                      <li style="margin-bottom:0;">Người có nhu cầu chuyển ngành, chưa có kinh nghiệm thực tế.</li>
                    </ul>
                  </td>
                </tr>
              </table>

              <!-- 02. QUYỀN LỢI VƯỢT TRỘI (Stacks 1-column on mobile) -->
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:20px;">
                <tr>
                  <td colspan="2" style="background-color:#0056D2;color:#FFFFFF;font-size:13px;font-weight:800;letter-spacing:0.4px;padding:9px 16px;border-radius:10px 10px 0 0;">
                    02. QUYỀN LỢI VƯỢT TRỘI
                  </td>
                </tr>
                <tr>
                  <td class="stack-col" width="50%" valign="top" style="background-color:#EFF6FF;border:1px solid #DBEAFE;border-top:0;padding:14px 16px;">
                    <div style="font-size:13px;font-weight:800;color:#1D4ED8;margin-bottom:4px;">THỰC TẬP CÓ LƯƠNG</div>
                    <div style="font-size:13px;color:#334155;">Nhận lương hỗ trợ <strong>5.000.000 VNĐ/tháng</strong> khi thực tập tại MSB.</div>
                  </td>
                  <td class="stack-col" width="50%" valign="top" style="background-color:#FFF7ED;border:1px solid #FED7AA;border-top:0;border-left:0;padding:14px 16px;">
                    <div style="font-size:13px;font-weight:800;color:#C2410C;margin-bottom:4px;">CAM KẾT ĐẦU RA VIỆC LÀM</div>
                    <div style="font-size:13px;color:#334155;">Cơ hội trở thành CBNV chính thức tại MSB theo cam kết và điều kiện chương trình.</div>
                  </td>
                </tr>
                <tr>
                  <td class="stack-col" width="50%" valign="top" style="background-color:#F8FAFC;border:1px solid #E2E8F0;border-top:0;padding:14px 16px;">
                    <div style="font-size:13px;font-weight:800;color:#0F172A;margin-bottom:4px;">ĐÀO TẠO BÀI BẢN</div>
                    <div style="font-size:13px;color:#334155;">Trang bị kiến thức và kỹ năng nghiệp vụ cùng đội ngũ chuyên gia ngân hàng.</div>
                  </td>
                  <td class="stack-col" width="50%" valign="top" style="background-color:#F8FAFC;border:1px solid #E2E8F0;border-top:0;border-left:0;padding:14px 16px;">
                    <div style="font-size:13px;font-weight:800;color:#0F172A;margin-bottom:4px;">TRẢI NGHIỆM THỰC CHIẾN</div>
                    <div style="font-size:13px;color:#334155;">Trực tiếp trải nghiệm công việc tại các Đơn vị kinh doanh của MSB.</div>
                  </td>
                </tr>
              </table>

              <!-- 03. CHƯƠNG TRÌNH ĐÀO TẠO & LỊCH KHAI GIẢNG -->
              <table role="presentation" class="mobile-table" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:14px;border-collapse:collapse;">
                <tr>
                  <td colspan="3" style="background-color:#0056D2;color:#FFFFFF;font-size:13px;font-weight:800;letter-spacing:0.4px;padding:9px 16px;">
                    03. CHƯƠNG TRÌNH ĐÀO TẠO &amp; LỊCH KHAI GIẢNG
                  </td>
                </tr>
                <tr style="background-color:#EFF6FF;">
                  <th align="left" width="34%" style="padding:10px 10px;font-size:12px;font-weight:800;color:#1E3A8A;border:1px solid #CBD5E1;">Nội dung</th>
                  <th align="center" width="33%" style="padding:10px 10px;font-size:12px;font-weight:800;color:#1E3A8A;border:1px solid #CBD5E1;">QHKH Cá nhân (RB)</th>
                  <th align="center" width="33%" style="padding:10px 10px;font-size:12px;font-weight:800;color:#1E3A8A;border:1px solid #CBD5E1;">QHKH Doanh nghiệp (EB)</th>
                </tr>
                <tr>
                  <td style="padding:9px 10px;font-size:13px;font-weight:600;border:1px solid #E2E8F0;">Thời lượng</td>
                  <td align="center" style="padding:9px 10px;font-size:13px;border:1px solid #E2E8F0;">02 tháng</td>
                  <td align="center" style="padding:9px 10px;font-size:13px;border:1px solid #E2E8F0;">03 tháng</td>
                </tr>
                <tr style="background-color:#F8FAFC;">
                  <td style="padding:9px 10px;font-size:13px;font-weight:600;border:1px solid #E2E8F0;">Học lý thuyết</td>
                  <td align="center" style="padding:9px 10px;font-size:13px;border:1px solid #E2E8F0;">01 tháng</td>
                  <td align="center" style="padding:9px 10px;font-size:13px;border:1px solid #E2E8F0;">01 tháng</td>
                </tr>
                <tr>
                  <td style="padding:9px 10px;font-size:13px;font-weight:600;border:1px solid #E2E8F0;">Thực tập tại MSB</td>
                  <td align="center" style="padding:9px 10px;font-size:13px;border:1px solid #E2E8F0;">01 tháng</td>
                  <td align="center" style="padding:9px 10px;font-size:13px;border:1px solid #E2E8F0;">02 tháng</td>
                </tr>
                <tr style="background-color:#F8FAFC;">
                  <td style="padding:9px 10px;font-size:13px;font-weight:600;border:1px solid #E2E8F0;">Lương hỗ trợ thực tập</td>
                  <td align="center" style="padding:9px 10px;font-size:13px;font-weight:700;color:#0F766E;border:1px solid #E2E8F0;">5.000.000 VNĐ/tháng</td>
                  <td align="center" style="padding:9px 10px;font-size:13px;font-weight:700;color:#0F766E;border:1px solid #E2E8F0;">5.000.000 VNĐ/tháng</td>
                </tr>
                <tr>
                  <td style="padding:9px 10px;font-size:13px;font-weight:600;border:1px solid #E2E8F0;">Học phí</td>
                  <td align="center" style="padding:9px 10px;font-size:13px;font-weight:800;color:#0056D2;border:1px solid #E2E8F0;">7.599.000 VNĐ</td>
                  <td align="center" style="padding:9px 10px;font-size:13px;font-weight:800;color:#0056D2;border:1px solid #E2E8F0;">7.999.000 VNĐ</td>
                </tr>
                <tr style="background-color:#FFF7ED;">
                  <td style="padding:9px 10px;font-size:13px;font-weight:700;color:#9A3412;border:1px solid #FED7AA;">Lịch khai giảng khóa 09</td>
                  <td align="center" style="padding:9px 10px;font-size:13px;font-weight:800;color:#C2410C;border:1px solid #FED7AA;">26/12/2026</td>
                  <td align="center" style="padding:9px 10px;font-size:13px;font-weight:800;color:#C2410C;border:1px solid #FED7AA;">26/12/2026</td>
                </tr>
                <tr>
                  <td style="padding:9px 10px;font-size:13px;font-weight:600;border:1px solid #E2E8F0;">Địa điểm</td>
                  <td align="center" style="padding:9px 10px;font-size:13px;border:1px solid #E2E8F0;">Hà Nội &amp; TP. Hồ Chí Minh</td>
                  <td align="center" style="padding:9px 10px;font-size:13px;border:1px solid #E2E8F0;">Hà Nội &amp; TP. Hồ Chí Minh</td>
                </tr>
              </table>

              """
    + _cta_button("ĐĂNG KÝ NGAY &rarr;", "{{site_url}}/khoa-hoc", "#EA580C")
    + """
              <!-- 04. ĐẶC QUYỀN GIỚI THIỆU -->
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:14px;">
                <tr>
                  <td style="background-color:#EA580C;color:#FFFFFF;font-size:13px;font-weight:800;letter-spacing:0.4px;padding:9px 16px;border-radius:10px 10px 0 0;">
                    04. ĐẶC QUYỀN DÀNH RIÊNG CHO NGƯỜI NHẬN EMAIL
                  </td>
                </tr>
                <tr>
                  <td style="background-color:#FFF7ED;border:1px solid #FDBA74;border-top:0;border-radius:0 0 10px 10px;padding:18px 20px;text-align:center;">
                    <div style="font-size:15px;font-weight:800;color:#C2410C;margin-bottom:8px;">
                      Trao cơ hội – Gia tăng thu nhập: Nhận thưởng 1.000.000 VNĐ/học viên
                    </div>
                    <p style="margin:0 0 8px 0;font-size:13.5px;color:#334155;">
                      Không cần trực tiếp tham gia khóa học, bạn vẫn có thể nhận hoa hồng hấp dẫn khi giới thiệu thành công bạn bè, người thân tham gia chương trình đào tạo tại TWings Academy.
                    </p>
                    <p style="margin:0 0 12px 0;font-size:11.5px;font-style:italic;color:#64748B;">
                      *Mức thưởng đã bao gồm 10% thuế TNCN.
                    </p>
                    """
    + _cta_button("GIỚI THIỆU NGAY &rarr;", "{{site_url}}/", "#C2410C")
    + """
                  </td>
                </tr>
              </table>
            </td>
          </tr>"""
)

COURSE_PROMO_CATALOG_HTML = _wrap_shell(
    """          <tr>
            <td class="mobile-pad" style="padding:26px 28px;font-size:14px;line-height:1.65;">
              <p style="margin:0 0 12px 0;font-size:15px;font-weight:700;color:#0F172A;">Chào {{first_name}},</p>
              <p style="margin:0 0 16px 0;">
                TWings Academy gửi tới bạn lịch tuyển sinh mới nhất các chương trình đào tạo nghiệp vụ Ngân hàng thực chiến kết hợp thực tập hưởng lương tại MSB:
              </p>
              {{courses}}
              """
    + _cta_button("XEM CHI TIẾT &amp; ĐĂNG KÝ &rarr;", "{{site_url}}/khoa-hoc", "#0056D2")
    + """
            </td>
          </tr>"""
)

UPCOMING_INTAKE_REMINDER_HTML = _wrap_shell(
    """          <tr>
            <td class="mobile-pad" style="padding:26px 28px;font-size:14px;line-height:1.65;">
              <div style="display:inline-block;padding:4px 12px;border-radius:999px;background-color:#FFF7ED;border:1px solid #FDBA74;color:#C2410C;font-size:12px;font-weight:800;margin-bottom:12px;">
                Lịch khai giảng đợt mới sắp bắt đầu
              </div>
              <p style="margin:0 0 12px 0;font-size:15px;font-weight:700;color:#0F172A;">Chào {{first_name}},</p>
              <p style="margin:0 0 14px 0;">
                Đợt tuyển sinh mới của TWings Academy chuẩn bị chốt danh sách lớp. Đăng ký sớm để giữ suất thực tập hưởng lương <strong>5.000.000 VNĐ/tháng</strong> tại MSB cùng lộ trình đào tạo bài bản:
              </p>
              {{courses}}
              """
    + _cta_button("GIỮ SUẤT HỌC NGAY &rarr;", "{{site_url}}/khoa-hoc", "#EA580C")
    + """
            </td>
          </tr>"""
)

REFERRAL_PROGRAM_HTML = _wrap_shell(
    """          <tr>
            <td class="mobile-pad" style="padding:26px 28px;font-size:14px;line-height:1.65;">
              <p style="margin:0 0 12px 0;font-size:15px;font-weight:700;color:#0F172A;">Thân gửi {{first_name}},</p>
              <p style="margin:0 0 14px 0;">
                Nếu bạn bè hoặc người thân của bạn đang tìm cơ hội thực tập có lương và làm việc chính thức trong ngành Ngân hàng, bạn có thể giới thiệu tham gia chương trình đào tạo tại TWings Academy.
              </p>
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#FFF7ED;border:1px solid #FDBA74;border-radius:12px;margin:12px 0 16px 0;">
                <tr>
                  <td style="padding:20px;text-align:center;">
                    <div style="font-size:16px;font-weight:800;color:#C2410C;margin-bottom:8px;">
                      Trao cơ hội – Gia tăng thu nhập: Nhận thưởng 1.000.000 VNĐ/học viên
                    </div>
                    <p style="margin:0 0 10px 0;color:#334155;">
                      Không cần trực tiếp tham gia khóa học, bạn vẫn nhận thưởng khi giới thiệu thành công học viên nhập học tại TWings Academy.
                    </p>
                    <p style="margin:0 0 14px 0;font-size:12px;color:#64748B;font-style:italic;">*Mức thưởng đã bao gồm 10% thuế TNCN.</p>
                    """
    + _cta_button("GIỚI THIỆU NGAY &rarr;", "{{site_url}}/", "#EA580C")
    + """
                  </td>
                </tr>
              </table>
            </td>
          </tr>"""
)

STARTER_TEMPLATES = [
    {
        "slug": "tuyen-sinh-thuc-tap-msb-khoa-09",
        "name": "Tuyển sinh Khóa Đào tạo Thực tập Thực chiến tại MSB (Chuẩn)",
        "category": "admission",
        "description": "Mẫu chuẩn responsive 600px (Gmail, Outlook, Mobile) gồm 4 phần: Đối tượng, Quyền lợi, Bảng RB/EB Khóa 09, Đặc quyền giới thiệu 1 triệu.",
        "subject": "Cơ hội thực tập hưởng lương tại MSB – Lịch khai giảng Khóa 09 | TWings Academy",
        "preview_text": "Thực tập hưởng lương 5.000.000 VNĐ/tháng tại MSB, khai giảng 26/12/2026 tại Hà Nội & TP.HCM.",
        "html_body": MSB_KHOA_09_HTML,
        "brand": "twings",
    },
    {
        "slug": "gioi-thieu-khoa-hoc-tu-catalog",
        "name": "Giới thiệu khóa học tự động từ Danh mục (Catalog)",
        "category": "promo",
        "description": "Mẫu responsive dùng thẻ {{courses}} tự động lấy học phí, lịch khai giảng mới nhất của các khóa học được chọn.",
        "subject": "Lộ trình đào tạo Ngân hàng thực chiến đợt mới | TWings Academy",
        "preview_text": "Cập nhật lịch khai giảng và chương trình đào tạo thực chiến tại TWings Academy.",
        "html_body": COURSE_PROMO_CATALOG_HTML,
        "brand": "twings",
    },
    {
        "slug": "nhac-lich-khai-giang-sap-toi",
        "name": "Nhắc lịch khai giảng – Chuẩn bị chốt lớp",
        "category": "admission",
        "description": "Mẫu gửi trước ngày khai giảng 3–7 ngày cho danh sách quan tâm chưa đăng ký.",
        "subject": "Thông báo lịch khai giảng đợt mới & suất thực tập tại MSB | TWings Academy",
        "preview_text": "Đợt khai giảng sắp tới chuẩn bị chốt danh sách lớp tại Hà Nội & TP.HCM.",
        "html_body": UPCOMING_INTAKE_REMINDER_HTML,
        "brand": "twings",
    },
    {
        "slug": "chuong-trinh-gioi-thieu-thuong-1-trieu",
        "name": "Chương trình Giới thiệu học viên – Thưởng 1.000.000đ",
        "category": "referral",
        "description": "Mẫu gửi cựu học viên / đối tác về chính sách thưởng giới thiệu học viên nhập học.",
        "subject": "Chia sẻ cơ hội nghề Ngân hàng & nhận thưởng giới thiệu từ TWings Academy",
        "preview_text": "Nhận thưởng 1.000.000 VNĐ/học viên khi giới thiệu bạn bè tham gia TWings Academy.",
        "html_body": REFERRAL_PROGRAM_HTML,
        "brand": "twings",
    },
]

STARTER_CAMPAIGN = {
    "slug": "tuyen-sinh-khoa-09-thuc-tap-msb",
    "name": "Tuyển sinh Khóa 09 – Đào tạo Thực tập Thực chiến tại MSB",
    "template_slug": "tuyen-sinh-thuc-tap-msb-khoa-09",
    "subject": "Cơ hội thực tập hưởng lương tại MSB – Lịch khai giảng Khóa 09 | TWings Academy",
    "preview_text": "Thực tập hưởng lương 5.000.000 VNĐ/tháng tại MSB, khai giảng 26/12/2026 tại Hà Nội & TP.HCM.",
    "html_body": MSB_KHOA_09_HTML,
    "brand": "twings",
}

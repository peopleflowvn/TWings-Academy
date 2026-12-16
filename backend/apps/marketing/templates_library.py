# ruff: noqa: E501
"""Built-in Mailchimp-style Marketing Email Templates and starter MSB Khóa 09 campaign."""

from __future__ import annotations

MSB_KHOA_09_HTML = """<!doctype html>
<html lang="vi">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>Tuyển sinh Khóa Đào tạo Thực tập Thực chiến tại MSB | TWings Academy</title>
</head>
<body style="margin:0;padding:0;background-color:#F1F5F9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1E293B;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#F1F5F9;padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="660" cellpadding="0" cellspacing="0" border="0" style="max-width:660px;width:100%;background-color:#FFFFFF;border-radius:16px;overflow:hidden;border:1px solid #E2E8F0;">
          <!-- Header Banner -->
          <tr>
            <td style="padding:0;line-height:0;">
              <a href="{{site_url}}/" style="display:block;text-decoration:none;">
                <img src="{{site_url}}/images/email-marketing/header-tuyen-sinh-msb.jpg" alt="MSB x TWings Academy – Tuyển sinh Khóa Đào tạo Thực tập Thực chiến tại MSB" width="660" style="display:block;width:100%;height:auto;border:0;">
              </a>
            </td>
          </tr>

          <!-- Main Body -->
          <tr>
            <td style="padding:28px 30px 18px 30px;font-size:14px;line-height:1.65;color:#1E293B;">
              <p style="margin:0 0 12px 0;font-size:15px;font-weight:700;color:#0F172A;">Thân gửi {{first_name}},</p>
              <p style="margin:0 0 12px 0;">
                Với mong muốn đồng hành cùng thế hệ nhân sự trẻ trên hành trình chinh phục sự nghiệp ngân hàng,
                <strong>TWings Academy – Học viện Đào tạo Nghiệp vụ Ngân hàng Thực chiến</strong> mang đến chương trình đào tạo chuyên sâu, kết hợp giữa kiến thức nghiệp vụ bài bản và trải nghiệm làm việc thực tế tại
                <strong>Ngân hàng TMCP Hàng Hải Việt Nam (MSB)</strong>.
              </p>
              <p style="margin:0 0 22px 0;">
                Không chỉ trang bị kiến thức và kỹ năng chuyên môn, TWings Academy còn mở ra cơ hội
                <strong>thực tập hưởng lương</strong>, <strong>cam kết đầu ra việc làm</strong> theo điều kiện chương trình và phát triển sự nghiệp lâu dài tại MSB.
              </p>

              <!-- 01. ĐỐI TƯỢNG THAM GIA -->
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:22px;">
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

              <!-- 02. QUYỀN LỢI VƯỢT TRỘI -->
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:22px;">
                <tr>
                  <td colspan="2" style="background-color:#0056D2;color:#FFFFFF;font-size:13px;font-weight:800;letter-spacing:0.4px;padding:9px 16px;border-radius:10px 10px 0 0;">
                    02. QUYỀN LỢI VƯỢT TRỘI
                  </td>
                </tr>
                <tr>
                  <td width="50%" valign="top" style="background-color:#EFF6FF;border:1px solid #DBEAFE;border-top:0;padding:14px 16px;">
                    <div style="font-size:13px;font-weight:800;color:#1D4ED8;margin-bottom:4px;">THỰC TẬP CÓ LƯƠNG</div>
                    <div style="font-size:13px;color:#334155;">Nhận lương hỗ trợ <strong>5.000.000 VNĐ/tháng</strong> khi thực tập tại MSB.</div>
                  </td>
                  <td width="50%" valign="top" style="background-color:#FFF7ED;border:1px solid #FED7AA;border-top:0;border-left:0;padding:14px 16px;">
                    <div style="font-size:13px;font-weight:800;color:#C2410C;margin-bottom:4px;">CAM KẾT ĐẦU RA VIỆC LÀM</div>
                    <div style="font-size:13px;color:#334155;">Cơ hội trở thành CBNV chính thức tại MSB theo cam kết và điều kiện chương trình.</div>
                  </td>
                </tr>
                <tr>
                  <td width="50%" valign="top" style="background-color:#F8FAFC;border:1px solid #E2E8F0;border-top:0;border-radius:0 0 0 10px;padding:14px 16px;">
                    <div style="font-size:13px;font-weight:800;color:#0F172A;margin-bottom:4px;">ĐÀO TẠO BÀI BẢN</div>
                    <div style="font-size:13px;color:#334155;">Trang bị kiến thức và kỹ năng nghiệp vụ cùng đội ngũ chuyên gia ngân hàng.</div>
                  </td>
                  <td width="50%" valign="top" style="background-color:#F8FAFC;border:1px solid #E2E8F0;border-top:0;border-left:0;border-radius:0 0 10px 0;padding:14px 16px;">
                    <div style="font-size:13px;font-weight:800;color:#0F172A;margin-bottom:4px;">TRẢI NGHIỆM THỰC CHIẾN</div>
                    <div style="font-size:13px;color:#334155;">Trực tiếp trải nghiệm công việc tại các Đơn vị kinh doanh của MSB.</div>
                  </td>
                </tr>
              </table>

              <!-- 03. CHƯƠNG TRÌNH ĐÀO TẠO & LỊCH KHAI GIẢNG -->
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:18px;border-collapse:separate;border-spacing:0;">
                <tr>
                  <td colspan="3" style="background-color:#0056D2;color:#FFFFFF;font-size:13px;font-weight:800;letter-spacing:0.4px;padding:9px 16px;border-radius:10px 10px 0 0;">
                    03. CHƯƠNG TRÌNH ĐÀO TẠO &amp; LỊCH KHAI GIẢNG
                  </td>
                </tr>
                <tr style="background-color:#EFF6FF;">
                  <th align="left" style="padding:10px 12px;font-size:12px;font-weight:800;color:#1E3A8A;border:1px solid #CBD5E1;border-top:0;">Nội dung</th>
                  <th align="center" style="padding:10px 12px;font-size:12px;font-weight:800;color:#1E3A8A;border:1px solid #CBD5E1;border-top:0;border-left:0;">Quan hệ Khách hàng Cá nhân (RB)</th>
                  <th align="center" style="padding:10px 12px;font-size:12px;font-weight:800;color:#1E3A8A;border:1px solid #CBD5E1;border-top:0;border-left:0;">Quan hệ Khách hàng Doanh nghiệp (EB)</th>
                </tr>
                <tr>
                  <td style="padding:9px 12px;font-size:13px;font-weight:600;border:1px solid #E2E8F0;border-top:0;">Thời lượng</td>
                  <td align="center" style="padding:9px 12px;font-size:13px;border:1px solid #E2E8F0;border-top:0;border-left:0;">02 tháng</td>
                  <td align="center" style="padding:9px 12px;font-size:13px;border:1px solid #E2E8F0;border-top:0;border-left:0;">03 tháng</td>
                </tr>
                <tr style="background-color:#F8FAFC;">
                  <td style="padding:9px 12px;font-size:13px;font-weight:600;border:1px solid #E2E8F0;border-top:0;">Học lý thuyết</td>
                  <td align="center" style="padding:9px 12px;font-size:13px;border:1px solid #E2E8F0;border-top:0;border-left:0;">01 tháng</td>
                  <td align="center" style="padding:9px 12px;font-size:13px;border:1px solid #E2E8F0;border-top:0;border-left:0;">01 tháng</td>
                </tr>
                <tr>
                  <td style="padding:9px 12px;font-size:13px;font-weight:600;border:1px solid #E2E8F0;border-top:0;">Thực tập tại MSB</td>
                  <td align="center" style="padding:9px 12px;font-size:13px;border:1px solid #E2E8F0;border-top:0;border-left:0;">01 tháng</td>
                  <td align="center" style="padding:9px 12px;font-size:13px;border:1px solid #E2E8F0;border-top:0;border-left:0;">02 tháng</td>
                </tr>
                <tr style="background-color:#F8FAFC;">
                  <td style="padding:9px 12px;font-size:13px;font-weight:600;border:1px solid #E2E8F0;border-top:0;">Lương hỗ trợ thực tập</td>
                  <td align="center" style="padding:9px 12px;font-size:13px;font-weight:700;color:#0F766E;border:1px solid #E2E8F0;border-top:0;border-left:0;">5.000.000 VNĐ/tháng</td>
                  <td align="center" style="padding:9px 12px;font-size:13px;font-weight:700;color:#0F766E;border:1px solid #E2E8F0;border-top:0;border-left:0;">5.000.000 VNĐ/tháng</td>
                </tr>
                <tr>
                  <td style="padding:9px 12px;font-size:13px;font-weight:600;border:1px solid #E2E8F0;border-top:0;">Học phí</td>
                  <td align="center" style="padding:9px 12px;font-size:13px;font-weight:800;color:#0056D2;border:1px solid #E2E8F0;border-top:0;border-left:0;">7.599.000 VNĐ</td>
                  <td align="center" style="padding:9px 12px;font-size:13px;font-weight:800;color:#0056D2;border:1px solid #E2E8F0;border-top:0;border-left:0;">7.999.000 VNĐ</td>
                </tr>
                <tr style="background-color:#FFF7ED;">
                  <td style="padding:9px 12px;font-size:13px;font-weight:700;color:#9A3412;border:1px solid #FED7AA;border-top:0;">Lịch khai giảng khóa 09</td>
                  <td align="center" style="padding:9px 12px;font-size:13px;font-weight:800;color:#C2410C;border:1px solid #FED7AA;border-top:0;border-left:0;">26/12/2026</td>
                  <td align="center" style="padding:9px 12px;font-size:13px;font-weight:800;color:#C2410C;border:1px solid #FED7AA;border-top:0;border-left:0;">26/12/2026</td>
                </tr>
                <tr>
                  <td style="padding:9px 12px;font-size:13px;font-weight:600;border:1px solid #E2E8F0;border-top:0;border-radius:0 0 0 10px;">Địa điểm</td>
                  <td align="center" style="padding:9px 12px;font-size:13px;border:1px solid #E2E8F0;border-top:0;border-left:0;">Hà Nội &amp; TP. Hồ Chí Minh</td>
                  <td align="center" style="padding:9px 12px;font-size:13px;border:1px solid #E2E8F0;border-top:0;border-left:0;border-radius:0 0 10px 0;">Hà Nội &amp; TP. Hồ Chí Minh</td>
                </tr>
              </table>

              <!-- CTA Button 1: ĐĂNG KÝ NGAY -->
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:6px 0 24px 0;">
                <tr>
                  <td align="center">
                    <a href="{{site_url}}/khoa-hoc" style="display:inline-block;text-decoration:none;">
                      <img src="{{site_url}}/images/email-marketing/btn-dang-ky-ngay.jpg" alt="ĐĂNG KÝ NGAY!" width="210" style="display:block;width:210px;max-width:100%;height:auto;border:0;">
                    </a>
                  </td>
                </tr>
              </table>

              <!-- 04. ĐẶC QUYỀN GIỚI THIỆU -->
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:20px;">
                <tr>
                  <td style="background-color:#EA580C;color:#FFFFFF;font-size:13px;font-weight:800;letter-spacing:0.4px;padding:9px 16px;border-radius:10px 10px 0 0;">
                    04. ĐẶC QUYỀN DÀNH RIÊNG CHO NGƯỜI NHẬN EMAIL
                  </td>
                </tr>
                <tr>
                  <td style="background-color:#FFF7ED;border:1px solid #FDBA74;border-top:0;border-radius:0 0 10px 10px;padding:18px 20px;text-align:center;">
                    <div style="font-size:15px;font-weight:800;color:#C2410C;margin-bottom:8px;">
                      TRAO CƠ HỘI – GIA TĂNG THU NHẬP: NHẬN THƯỞNG 1.000.000 VNĐ/HỌC VIÊN
                    </div>
                    <p style="margin:0 0 8px 0;font-size:13.5px;color:#334155;">
                      Không cần trực tiếp tham gia khóa học, bạn vẫn có thể nhận hoa hồng hấp dẫn khi giới thiệu thành công bạn bè, người thân tham gia chương trình đào tạo tại TWings Academy.
                    </p>
                    <p style="margin:0 0 14px 0;font-size:11.5px;font-style:italic;color:#64748B;">
                      *Mức thưởng đã bao gồm 10% thuế TNCN.
                    </p>
                    <a href="{{site_url}}/" style="display:inline-block;text-decoration:none;">
                      <img src="{{site_url}}/images/email-marketing/btn-gioi-thieu-ngay.jpg" alt="GIỚI THIỆU NGAY!" width="210" style="display:inline-block;width:210px;max-width:100%;height:auto;border:0;">
                    </a>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Footer Banner -->
          <tr>
            <td style="padding:0;line-height:0;">
              <a href="{{site_url}}/" style="display:block;text-decoration:none;">
                <img src="{{site_url}}/images/email-marketing/footer-twings-contact.jpg" alt="TWings Academy – Hotline Ms. Hường 0843 314 382 – https://www.twings.edu.vn/" width="660" style="display:block;width:100%;height:auto;border:0;">
              </a>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>"""

COURSE_PROMO_CATALOG_HTML = """<!doctype html>
<html lang="vi">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background-color:#F1F5F9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1E293B;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#F1F5F9;padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="660" cellpadding="0" cellspacing="0" border="0" style="max-width:660px;width:100%;background-color:#FFFFFF;border-radius:16px;overflow:hidden;border:1px solid #E2E8F0;">
          <tr>
            <td style="padding:0;line-height:0;">
              <img src="{{site_url}}/images/email-marketing/header-tuyen-sinh-msb.jpg" alt="TWings Academy" width="660" style="display:block;width:100%;height:auto;border:0;">
            </td>
          </tr>
          <tr>
            <td style="padding:28px 30px;font-size:14px;line-height:1.65;">
              <p style="margin:0 0 12px 0;font-size:15px;font-weight:700;color:#0F172A;">Chào {{first_name}},</p>
              <p style="margin:0 0 16px 0;">
                TWings Academy vừa mở đợt tuyển sinh mới dành cho ứng viên khu vực <strong>{{area}}</strong>.
                Mời bạn khám phá các chương trình đào tạo thực chiến nổi bật dưới đây:
              </p>
              {{courses}}
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:20px 0 8px 0;">
                <tr>
                  <td align="center">
                    <a href="{{site_url}}/khoa-hoc" style="display:inline-block;text-decoration:none;">
                      <img src="{{site_url}}/images/email-marketing/btn-dang-ky-ngay.jpg" alt="ĐĂNG KÝ NGAY!" width="200" style="display:block;width:200px;height:auto;border:0;">
                    </a>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:0;line-height:0;">
              <img src="{{site_url}}/images/email-marketing/footer-twings-contact.jpg" alt="TWings Academy" width="660" style="display:block;width:100%;height:auto;border:0;">
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>"""

UPCOMING_INTAKE_REMINDER_HTML = """<!doctype html>
<html lang="vi">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background-color:#F1F5F9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1E293B;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#F1F5F9;padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="660" cellpadding="0" cellspacing="0" border="0" style="max-width:660px;width:100%;background-color:#FFFFFF;border-radius:16px;overflow:hidden;border:1px solid #E2E8F0;">
          <tr>
            <td style="padding:0;line-height:0;">
              <img src="{{site_url}}/images/email-marketing/header-tuyen-sinh-msb.jpg" alt="TWings Academy" width="660" style="display:block;width:100%;height:auto;border:0;">
            </td>
          </tr>
          <tr>
            <td style="padding:28px 30px;font-size:14px;line-height:1.65;">
              <div style="display:inline-block;padding:4px 12px;border-radius:999px;background:#FEF2F2;color:#B91C1C;font-size:12px;font-weight:800;margin-bottom:12px;">
                SẮP ĐÓNG ĐĂNG KÝ ĐỢT KHAI GIẢNG MỚI
              </div>
              <p style="margin:0 0 12px 0;font-size:15px;font-weight:700;color:#0F172A;">Chào {{first_name}},</p>
              <p style="margin:0 0 14px 0;">
                Chỉ còn ít suất cuối cùng cho đợt khai giảng sắp tới của TWings Academy. Đăng ký sớm ngay hôm nay để giữ suất thực tập hưởng lương <strong>5.000.000 VNĐ/tháng</strong> tại MSB!
              </p>
              {{courses}}
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:18px 0 8px 0;">
                <tr>
                  <td align="center">
                    <a href="{{site_url}}/khoa-hoc" style="display:inline-block;text-decoration:none;">
                      <img src="{{site_url}}/images/email-marketing/btn-dang-ky-ngay.jpg" alt="ĐĂNG KÝ NGAY!" width="200" style="display:block;width:200px;height:auto;border:0;">
                    </a>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:0;line-height:0;">
              <img src="{{site_url}}/images/email-marketing/footer-twings-contact.jpg" alt="TWings Academy" width="660" style="display:block;width:100%;height:auto;border:0;">
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>"""

REFERRAL_PROGRAM_HTML = """<!doctype html>
<html lang="vi">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background-color:#F1F5F9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1E293B;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#F1F5F9;padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="660" cellpadding="0" cellspacing="0" border="0" style="max-width:660px;width:100%;background-color:#FFFFFF;border-radius:16px;overflow:hidden;border:1px solid #E2E8F0;">
          <tr>
            <td style="padding:0;line-height:0;">
              <img src="{{site_url}}/images/email-marketing/header-tuyen-sinh-msb.jpg" alt="TWings Academy" width="660" style="display:block;width:100%;height:auto;border:0;">
            </td>
          </tr>
          <tr>
            <td style="padding:28px 30px;font-size:14px;line-height:1.65;">
              <p style="margin:0 0 12px 0;font-size:15px;font-weight:700;color:#0F172A;">Thân gửi {{first_name}},</p>
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#FFF7ED;border:1px solid #FDBA74;border-radius:12px;margin:12px 0 20px 0;">
                <tr>
                  <td style="padding:20px;text-align:center;">
                    <div style="font-size:16px;font-weight:800;color:#C2410C;margin-bottom:8px;">
                      TRAO CƠ HỘI – GIA TĂNG THU NHẬP: NHẬN THƯỞNG 1.000.000 VNĐ/HỌC VIÊN
                    </div>
                    <p style="margin:0 0 10px 0;color:#334155;">
                      Giới thiệu bạn bè, người thân tham gia khóa đào tạo thực tập có lương tại MSB cùng TWings Academy để nhận ngay thưởng giới thiệu hấp dẫn.
                    </p>
                    <p style="margin:0 0 16px 0;font-size:12px;color:#64748B;font-style:italic;">*Mức thưởng đã bao gồm 10% thuế TNCN.</p>
                    <a href="{{site_url}}/" style="display:inline-block;text-decoration:none;">
                      <img src="{{site_url}}/images/email-marketing/btn-gioi-thieu-ngay.jpg" alt="GIỚI THIỆU NGAY!" width="210" style="display:inline-block;width:210px;height:auto;border:0;">
                    </a>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:0;line-height:0;">
              <img src="{{site_url}}/images/email-marketing/footer-twings-contact.jpg" alt="TWings Academy" width="660" style="display:block;width:100%;height:auto;border:0;">
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>"""

STARTER_TEMPLATES = [
    {
        "slug": "tuyen-sinh-thuc-tap-msb-khoa-09",
        "name": "Tuyển sinh Khóa Đào tạo Thực tập Thực chiến tại MSB (Chuẩn)",
        "category": "admission",
        "description": "Mẫu đầy đủ 4 phần (Đối tượng, Quyền lợi, Bảng chương trình RB/EB Khóa 09, Đặc quyền giới thiệu 1 triệu) kèm banner & nút CTA TWings x MSB.",
        "subject": "Cơ hội thực tập hưởng lương 5 triệu/tháng & cam kết đầu ra tại MSB – Khai giảng Khóa 09 | TWings Academy",
        "preview_text": "Thực tập có lương 5.000.000 VNĐ/tháng tại MSB, khai giảng 26/12/2026 tại Hà Nội & TP.HCM + thưởng giới thiệu 1.000.000đ/học viên.",
        "html_body": MSB_KHOA_09_HTML,
        "brand": "twings",
    },
    {
        "slug": "gioi-thieu-khoa-hoc-tu-catalog",
        "name": "Giới thiệu khóa học tự động từ Danh mục (Catalog)",
        "category": "promo",
        "description": "Mẫu linh hoạt dùng thẻ {{courses}} tự động lấy ảnh, học phí, lịch khai giảng mới nhất của các khóa học bạn tick chọn.",
        "subject": "Khám phá lộ trình đào tạo Ngân hàng thực chiến mới nhất | TWings Academy",
        "preview_text": "Lịch khai giảng mới nhất & ưu đãi học phí từ TWings Academy.",
        "html_body": COURSE_PROMO_CATALOG_HTML,
        "brand": "twings",
    },
    {
        "slug": "nhac-lich-khai-giang-sap-toi",
        "name": "Nhắc lịch khai giảng – Sắp đóng đăng ký",
        "category": "admission",
        "description": "Mẫu thúc đẩy chuyển đổi (urgency) gửi trước ngày khai giảng 3–7 ngày cho danh sách chưa đăng ký.",
        "subject": "[Sắp khai giảng] Giữ suất thực tập có lương 5 triệu/tháng tại MSB | TWings Academy",
        "preview_text": "Chỉ còn ít suất cuối cùng cho đợt khai giảng sắp tới.",
        "html_body": UPCOMING_INTAKE_REMINDER_HTML,
        "brand": "twings",
    },
    {
        "slug": "chuong-trinh-gioi-thieu-thuong-1-trieu",
        "name": "Chương trình Giới thiệu học viên – Thưởng 1.000.000đ",
        "category": "referral",
        "description": "Mẫu chuyên biệt gửi cựu học viên / đối tác để giới thiệu bạn bè nhận hoa hồng 1.000.000 VNĐ/học viên.",
        "subject": "Trao cơ hội – Nhận thưởng 1.000.000 VNĐ/học viên giới thiệu thành công | TWings Academy",
        "preview_text": "Không cần trực tiếp học, vẫn nhận thưởng 1.000.000 VNĐ khi giới thiệu bạn bè tham gia TWings Academy.",
        "html_body": REFERRAL_PROGRAM_HTML,
        "brand": "twings",
    },
]

STARTER_CAMPAIGN = {
    "slug": "tuyen-sinh-khoa-09-thuc-tap-msb",
    "name": "Tuyển sinh Khóa 09 – Đào tạo Thực tập Thực chiến tại MSB",
    "template_slug": "tuyen-sinh-thuc-tap-msb-khoa-09",
    "subject": "Cơ hội thực tập hưởng lương 5 triệu/tháng & cam kết đầu ra tại MSB – Khai giảng Khóa 09 | TWings Academy",
    "preview_text": "Thực tập có lương 5.000.000 VNĐ/tháng tại MSB, khai giảng 26/12/2026 tại Hà Nội & TP.HCM + thưởng giới thiệu 1.000.000đ/học viên.",
    "html_body": MSB_KHOA_09_HTML,
    "brand": "twings",
}

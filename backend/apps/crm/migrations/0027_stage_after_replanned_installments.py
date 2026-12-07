"""
Registrations whose installments were re-planned so the money already received covered the first one
(before 07/12/2026): they got the right to study but the stage stayed in the open group ("4. Cần đóng học
phí"…), and a paid stage cannot be set by hand. The stage now follows the money, as on a payment.
Only those re-planned registrations are touched; history is noted on each.
"""

from django.db import migrations

OPEN = ("potential", "consulting", "agreed", "to_pay")


def forwards(apps, schema_editor):
    Order = apps.get_model("crm", "Order")
    Activity = apps.get_model("crm", "Activity")
    stuck = Order.objects.filter(
        learning_access=True,
        parent__isnull=True,
        status__in=("pending", "paid"),
        crm_status__in=OPEN,
        timeline_activities__title="Sửa lịch trả góp",
    ).distinct()
    for order in stuck:
        receivable = order.total_receivable or order.amount
        paid_in_full = order.status == "paid" or (receivable and order.total_paid_amount >= receivable)
        order.crm_status = "paid" if paid_in_full else "part_paid"
        order.save(update_fields=["crm_status", "updated_at"])
        Activity.objects.create(
            order=order,
            type="note",
            title="Cập nhật giai đoạn theo học phí đã đóng (lỗi chia kỳ trước 07/12/2026)",
            actor="Hệ thống",
        )


class Migration(migrations.Migration):
    dependencies = [("crm", "0026_backfill_smart_matching")]

    operations = [migrations.RunPython(forwards, migrations.RunPython.noop)]

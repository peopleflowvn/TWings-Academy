"""
Merge CRM stages "3. Đồng ý học" (agreed) and "4. Cần đóng học phí" (to_pay) into one stage
"3. Đồng ý học – Cần đóng học phí" (code: to_pay), backfill every existing Order in the system,
and renumber the following stages (4. Đã đóng phí, 5. Đã đóng 1 phần học phí, 6. Onboard).
"""

from django.db import migrations

KIND = "crm_stage"

NEW_STAGES = [
    ("potential", "1. Tiềm năng", "open"),
    ("consulting", "2. Đang tư vấn", "open"),
    ("to_pay", "3. Đồng ý học – Cần đóng học phí", "open"),
    ("paid", "4. Đã đóng phí", "paid"),
    ("part_paid", "5. Đã đóng 1 phần học phí", "paid"),
    ("onboard", "6. Onboard", "onboard"),
    ("refused_1", "0. Từ chối lần 1", "call_again"),
    ("refused_2", "0. Từ chối lần 2", "call_again"),
    ("refused_3", "0. Từ chối lần 3", "closed"),
    ("unreachable", "0. Không gọi được", "closed"),
    ("mistaken", "0. Đăng ký nhầm", "closed"),
    ("test", "0. Test", "closed"),
]

# Previous default names for the renumbered stages so custom staff renames are respected if any,
# while every default numbered label gets cleanly updated.
PREVIOUS_DEFAULT_NAMES = {
    "to_pay": {"4. Cần đóng học phí", "3. Đồng ý học"},
    "paid": {"5. Đã đóng phí"},
    "part_paid": {"6. Đã đóng 1 phần học phí"},
    "onboard": {"7. Onboard"},
}

OLD_STAGES = [
    ("potential", "1. Tiềm năng", "open"),
    ("consulting", "2. Đang tư vấn", "open"),
    ("agreed", "3. Đồng ý học", "open"),
    ("to_pay", "4. Cần đóng học phí", "open"),
    ("paid", "5. Đã đóng phí", "paid"),
    ("part_paid", "6. Đã đóng 1 phần học phí", "paid"),
    ("onboard", "7. Onboard", "onboard"),
    ("refused_1", "0. Từ chối lần 1", "call_again"),
    ("refused_2", "0. Từ chối lần 2", "call_again"),
    ("refused_3", "0. Từ chối lần 3", "closed"),
    ("unreachable", "0. Không gọi được", "closed"),
    ("mistaken", "0. Đăng ký nhầm", "closed"),
    ("test", "0. Test", "closed"),
]


def merge_and_renumber(apps, schema_editor):
    ListItem = apps.get_model("crm", "ListItem")
    Order = apps.get_model("crm", "Order")

    # 1. Backfill every Order currently on "agreed" (or old string spellings) into "to_pay".
    Order.objects.filter(crm_status__in=("agreed", "3. Đồng ý học", "4. Cần đóng học phí")).update(
        crm_status="to_pay"
    )

    # 2. Remove the retired "agreed" stage from the stage list.
    ListItem.objects.filter(kind=KIND, code="agreed").delete()

    # 3. Update / create the 12 builtin stages with the new numbering and clean positions.
    builtin_codes = {code for code, _, _ in NEW_STAGES}
    for position, (code, new_name, group) in enumerate(NEW_STAGES):
        item = ListItem.objects.filter(kind=KIND, code=code).first()
        if item is None:
            ListItem.objects.update_or_create(
                kind=KIND,
                value=new_name,
                defaults={"code": code, "group": group, "position": position, "is_active": True},
            )
            continue

        item.position = position
        item.group = group
        item.is_active = True
        if code in PREVIOUS_DEFAULT_NAMES and item.value in PREVIOUS_DEFAULT_NAMES[code]:
            if not ListItem.objects.filter(kind=KIND, value=new_name).exclude(pk=item.pk).exists():
                item.value = new_name
        item.save(update_fields=["value", "group", "position", "is_active", "updated_at"])

    # 4. Keep any staff-added custom stages neatly ordered after the 12 builtin stages.
    next_pos = len(NEW_STAGES)
    for custom in (
        ListItem.objects.filter(kind=KIND).exclude(code__in=builtin_codes).order_by("position", "value")
    ):
        if custom.position != next_pos:
            custom.position = next_pos
            custom.save(update_fields=["position", "updated_at"])
        next_pos += 1


def split_back(apps, schema_editor):
    ListItem = apps.get_model("crm", "ListItem")
    for position, (code, old_name, group) in enumerate(OLD_STAGES):
        item = ListItem.objects.filter(kind=KIND, code=code).first()
        if item is None:
            ListItem.objects.update_or_create(
                kind=KIND,
                value=old_name,
                defaults={"code": code, "group": group, "position": position, "is_active": True},
            )
        else:
            item.position = position
            if not ListItem.objects.filter(kind=KIND, value=old_name).exclude(pk=item.pk).exists():
                item.value = old_name
            item.save(update_fields=["value", "position", "updated_at"])


class Migration(migrations.Migration):
    dependencies = [
        ("crm", "0028_learner_cv_fields"),
    ]

    operations = [
        migrations.RunPython(merge_and_renumber, split_back),
    ]

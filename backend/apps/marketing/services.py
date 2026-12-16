"""CRM Prospect Pool services: promote prospect to Sales Lead (Order) & sync from Learners."""

from __future__ import annotations

from django.db import transaction
from django.utils import timezone

from apps.catalog.models import Course
from apps.crm import stages
from apps.crm.learners import attach_learner
from apps.crm.models import Activity, Learner, Order

from .importer import _get_or_create_tags
from .models import AudienceList, MarketingContact


def promote_contact_to_lead(
    contact: MarketingContact,
    *,
    course: Course | None = None,
    owner=None,
    actor=None,
    note: str = "",
) -> Order:
    """
    Convert a prospect from the CRM Audience Pool into an active Sales CRM Lead (Order) at stage
    '1. Tiềm năng' so consultants follow up with full SLA tracking.
    """
    with transaction.atomic():
        order = Order.objects.create(
            course=course,
            course_title=course.title if course else "",
            interested_course=course.title if course else "",
            customer_name=contact.full_name or contact.email.split("@", 1)[0],
            customer_email=contact.email,
            customer_phone=contact.phone or "",
            crm_status=stages.POTENTIAL,
            source=(contact.source or "Email Marketing")[:100],
            assigned_to=owner,
            pic=((owner.name or owner.email) if owner else "")[:100],
            consult_detail=note or contact.note,
            attribution={
                "source": "email_marketing",
                "marketing_contact_id": str(contact.pk),
            },
        )
        learner = attach_learner(order)
        if learner and contact.learner_id != learner.pk:
            contact.learner = learner
            contact.save(update_fields=["learner", "updated_at"])
        tag = _get_or_create_tags(["Đã chuyển Lead"])[0]
        contact.tags.add(tag)

        actor_name = (actor.name or actor.email) if actor else "Hệ thống"
        Activity.objects.create(
            order=order,
            type="note",
            title="Chuyển từ Kho Data Tiềm năng (Email Marketing)",
            content=note or f"Liên hệ {contact.email} (điểm tương tác: {contact.engagement_score}).",
            actor=actor_name,
            actor_user=actor,
        )
    return order


def sync_learners_to_list(
    target_list: AudienceList,
    *,
    scope: str = "all",
    tag_names: list[str] | None = None,
) -> dict:
    """
    Sync existing CRM Learners into an AudienceList without re-subscribing opted-out contacts.
    scope:
      - 'all': every Learner with an email
      - 'unpaid': Learners who inquired (have Orders) but have no paid/enrolled Order
      - 'enrolled': Learners who have at least one paid/enrolled Order (alumni / upsell)
    """
    qs = Learner.objects.exclude(email="")
    if scope == "enrolled":
        qs = qs.filter(orders__crm_status__in=stages.ENROLLED).distinct()
    elif scope == "unpaid":
        qs = qs.filter(orders__isnull=False).exclude(orders__crm_status__in=stages.ENROLLED).distinct()

    tags = _get_or_create_tags(tag_names or [])
    created = 0
    updated = 0
    with transaction.atomic():
        for lr in qs.iterator(chunk_size=500):
            email = (lr.email or "").strip().lower()
            if not email or "@" not in email:
                continue
            contact, is_new = MarketingContact.objects.get_or_create(
                email_index=lr.email_index,
                defaults={
                    "email": email,
                    "full_name": lr.full_name[:200],
                    "phone": lr.phone[:32],
                    "area": lr.area[:100],
                    "university": lr.university[:200],
                    "major": lr.major[:200],
                    "graduation_year": lr.graduation_year[:10],
                    "source": "CRM Học viên",
                    "learner": lr,
                },
            )
            if not is_new and not contact.learner_id:
                contact.learner = lr
                contact.save(update_fields=["learner", "updated_at"])
            contact.lists.add(target_list)
            if tags:
                contact.tags.add(*tags)
            if is_new:
                created += 1
            else:
                updated += 1
    return {"created": created, "updated": updated, "synced_at": timezone.now()}


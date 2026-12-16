"""Background task for Email Marketing campaign delivery."""

from django.tasks import task

from .campaigns import deliver_campaign


@task
def deliver_campaign_task(campaign_id: str) -> None:
    deliver_campaign(campaign_id)


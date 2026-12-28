from datetime import timedelta
from math import ceil

from django.db import transaction
from django.db.models import Count, F, Prefetch, Q
from django.db.models.functions import Now
from django.utils import timezone
from django.utils.crypto import salted_hmac
from rest_framework.exceptions import Throttled

from .models import Location, LoginWindow, QuestStatus, Run, RunStatus

LOGIN_PERIOD = timedelta(minutes=1)
LOGIN_LIMIT = 5


@transaction.atomic
def limit_login(*, address: str, username: str):
    """Lock IP first, then username. Never trust client-supplied forwarding headers."""
    for scope, value in (("ip", address), ("user", username.casefold())):
        key = salted_hmac(f"login.{scope}", value, algorithm="sha256").hexdigest()
        window, _ = LoginWindow.objects.select_for_update().get_or_create(pk=key)
        now = timezone.now()
        attempts = [t for t in window.attempts if t > now - LOGIN_PERIOD]
        if len(attempts) >= LOGIN_LIMIT:
            raise Throttled(wait=ceil((attempts[0] + LOGIN_PERIOD - now).total_seconds()))
        window.attempts = [*attempts, now]
        window.save(update_fields=["attempts"])


def location_summaries():
    """Read-only snapshot. Expired holds stop consuming capacity even before cleanup."""
    occupied = Q(quests__status__in=[QuestStatus.ACCEPTED, QuestStatus.COLLECTED]) | Q(
        quests__status=QuestStatus.HELD, quests__hold_until__gt=Now(), quests__expires_at__gt=Now()
    )
    available = (
        Run.objects.filter(status=RunStatus.OPEN, expires_at__gt=Now())
        .only("id", "location_id", "capacity")
        .annotate(free=F("capacity") - Count("quests", filter=occupied))
        .filter(free__gt=0)
    )
    locations = (
        Location.objects.filter(enabled=True)
        .order_by("-created_at", "-id")
        .prefetch_related(Prefetch("runs", queryset=available, to_attr="available_runs"))[:100]
    )
    return [
        {
            "id": str(loc.pk),
            "name": loc.name,
            "openRuns": len(loc.available_runs),
            "openSlots": sum(run.free for run in loc.available_runs),
        }
        for loc in locations
    ]

from uuid import UUID

from django.db.models import F, Q
from django.db.models.functions import Now
from rest_framework.exceptions import NotFound

from .api import unavailable
from .authentication import is_student
from .models import LIVE_RUNS, Assignment, QuestStatus


def public_user(user):
    profile = user.profile
    return {"id": str(profile.pk), "alias": profile.alias}


def chat_assignment(*, user, quest_id, assignment_id, for_write=False) -> Assignment:
    """Only an exact, current, undisputed assignment grants access to its thread."""
    if for_write:
        # Phase 2 must lock Run -> Quest -> Assignment and recheck inside mutation.
        raise unavailable()
    if not is_student(user):
        raise NotFound()
    try:
        quest_id, assignment_id = UUID(str(quest_id)), UUID(str(assignment_id))
    except ValueError:
        raise NotFound() from None

    accepted = Q(
        quest__status=QuestStatus.ACCEPTED,
        collected_at__isnull=True,
        run__status__in=LIVE_RUNS,
        run__expires_at__gt=Now(),
    )
    # Run expiry cannot transfer custody or close a collected parcel's thread.
    collected = Q(quest__status=QuestStatus.COLLECTED, collected_at__isnull=False)
    assignment = (
        Assignment.objects.select_related("quest", "run")
        .filter(
            Q(quest__requester=user) | Q(run__runner=user),
            accepted | collected,
            pk=assignment_id,
            quest_id=quest_id,
            quest__run_id=F("run_id"),
            quest__location_id=F("run__location_id"),
            quest__on_hold=False,
            released_at__isnull=True,
            completed_at__isnull=True,
        )
        .exclude(quest__requester_id=F("run__runner_id"))
        .first()
    )
    if assignment is None:
        raise NotFound()
    return assignment

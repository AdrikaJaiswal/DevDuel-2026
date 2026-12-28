"""Expiry is shared by reads, the command and the already locked write path."""

from collections.abc import Collection
from datetime import datetime
from uuid import UUID, uuid4

from django.db import transaction
from django.db.models import Q, QuerySet
from django.utils import timezone

from .access import _lock_rows
from .api import unavailable
from .models import LIVE_RUNS, Assignment, Event, Quest, QuestStatus, Run, RunStatus
from .transitions import record


def _due(at: datetime) -> Q:
    return (
        Q(status=QuestStatus.PENDING, expires_at__lte=at)
        | (Q(status=QuestStatus.HELD) & (
            Q(hold_until__lte=at) | Q(expires_at__lte=at) | Q(run__expires_at__lte=at)
            | ~Q(run__status=RunStatus.OPEN)
        ))
        | (Q(status=QuestStatus.ACCEPTED) & (
            Q(run__expires_at__lte=at) | ~Q(run__status__in=LIVE_RUNS)
        ))
    )


def reconcile_locked(run_ids: Collection[UUID], quest_ids: Collection[UUID], at: datetime) -> int:
    """Caller locked runs and their linked work. Leave disputed and collected work alone."""
    if not transaction.get_connection().in_atomic_block:
        raise unavailable()
    events = []
    request_id = uuid4()
    expired = list(Run.objects.filter(pk__in=run_ids, status__in=LIVE_RUNS, expires_at__lte=at))
    for run in expired:
        events.append(record(
            actor_id=None, action="EXPIRE_RUN", old_status=run.status, new_status=RunStatus.EXPIRED,
            run_id=run.pk, request_id=request_id, recipient_id=run.runner_id, kind="RUN_ENDED",
        ))
    if expired:
        Run.objects.filter(pk__in=[r.pk for r in expired]).update(status=RunStatus.EXPIRED, ended_at=at)

    # Ignore any discovery that moved outside this lock set. A writer will retry
    # from discovery if it needs that new linkage.
    subjects = Q(pk__in=quest_ids, run__isnull=True) | Q(run_id__in=run_ids)
    due = list(Quest.objects.filter(subjects, _due(at), on_hold=False))
    accepted = {q.pk: q.run_id for q in due if q.status == QuestStatus.ACCEPTED}
    if accepted:
        active = Assignment.objects.filter(
            quest_id__in=accepted, released_at=None, completed_at=None, collected_at=None
        )
        if dict(active.values_list("quest_id", "run_id")) != accepted:
            raise unavailable()
        active.update(released_at=at, release_reason="RUN_EXPIRED")

    for quest in due:
        old = quest.status
        quest.status = QuestStatus.EXPIRED if quest.expires_at <= at else QuestStatus.PENDING
        events.append(record(
            actor_id=None, action="EXPIRE_QUEST" if quest.status == QuestStatus.EXPIRED else "RELEASE",
            old_status=old, new_status=quest.status, quest_id=quest.pk, run_id=quest.run_id,
            request_id=request_id, recipient_id=quest.requester_id,
            kind="EXPIRED" if quest.status == QuestStatus.EXPIRED else "RELEASED",
        ))
        quest.run_id = quest.hold_until = None
        quest.updated_at = at
    if due:
        Quest.objects.bulk_update(due, ["status", "run", "hold_until", "updated_at"])
    if events:
        Event.objects.bulk_create(events)
    return len(events)


def reconcile_due(*, runs: QuerySet[Run] | None = None, quests: QuerySet[Quest] | None = None) -> int:
    """Discover only relevant due IDs. Each batch takes the standard ordered locks."""
    at = timezone.now()
    run_ids = set()
    if runs is not None:
        run_ids.update(runs.filter(status__in=LIVE_RUNS, expires_at__lte=at).values_list("pk", flat=True))
    pending = []
    if quests is not None:
        for pk, run_id in quests.filter(_due(at), on_hold=False).values_list("id", "run_id"):
            if run_id:
                run_ids.add(run_id)
            else:
                pending.append(pk)
    count = 0
    runs_due = sorted(run_ids)
    for start in range(0, max(len(runs_due), len(pending)), 100):
        batch = runs_due[start:start + 100]
        unlinked = pending[start:start + 100]
        with transaction.atomic():
            _lock_rows(batch, unlinked, include_linked=True)
            count += reconcile_locked(batch, unlinked, timezone.now())
    return count

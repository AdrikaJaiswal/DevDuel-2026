"""Visibility-filtered workflow queries. Lists hydrate participant aliases in one query."""

from uuid import UUID

from django.contrib.auth.models import User
from django.db.models import Case, Exists, OuterRef, Q, QuerySet, Subquery, When
from django.db.models.functions import Now
from django.shortcuts import get_object_or_404
from django.utils import timezone

from .access import linked_assignments, owned_run
from .api import ApiError
from .expiry import reconcile_due
from .models import LIVE_RUNS, Assignment, Location, Quest, QuestStatus, Run, RunStatus, Skip
from .services import eligible_students, with_availability
from .workflow_serializers import QuestOutput, RunOutput


def quests() -> QuerySet[Quest]:
    current = linked_assignments().filter(quest_id=OuterRef("pk")).order_by("-accepted_at", "-pk")
    return Quest.objects.select_related("requester__profile", "run__runner__profile").annotate(
        current_assignment=Subquery(current.values("pk")[:1])
    )


def quest_data(user: User, resource_id: UUID) -> dict:
    return QuestOutput(get_object_or_404(quests(), pk=resource_id, requester=user)).data


def skipped_data(user: User, run: Run, resource_id: UUID) -> dict:
    # A dismissal never grants access to later assignment, custody or history.
    quest = get_object_or_404(
        quests().exclude(requester=user), pk=resource_id, location_id=run.location_id,
        status=QuestStatus.PENDING, on_hold=False, requester__in=eligible_students(),
        skips__run=run, skips__run__runner=user,
    )
    return QuestOutput(quest).data


def accepted_data(user: User, run: Run, resource_id: UUID) -> dict:
    # Re-evaluate after expiry, including on replay. A former runner loses access.
    quest = get_object_or_404(
        quests(), pk=resource_id, run=run, run__runner=user, current_assignment__isnull=False
    )
    return QuestOutput(quest).data


def mine(user: User, role: str) -> QuerySet[Quest]:
    if role == "requester":
        visible = Q(requester=user)
    elif role == "runner":
        prior = Assignment.objects.filter(
            Q(release_reason="CANCELLED") | Q(returned_at__isnull=False),
            quest_id=OuterRef("pk"), run__runner=user,
        )
        visible = Q(run__runner=user) | (Q(status=QuestStatus.CANCELLED) & Exists(prior))
    else:
        raise ApiError("INVALID", "Choose a history view.", 400,
                       {"as": "Expected requester or runner."})
    reconcile_due(quests=Quest.objects.filter(visible))
    rows = quests().filter(visible)
    if role == "runner":
        rows = rows.filter(
            Q(status__in=[QuestStatus.HELD, QuestStatus.CANCELLED]) | Q(current_assignment__isnull=False)
        )
    return rows.order_by("-created_at", "-pk")[:100]


def detail(user: User, q: UUID) -> dict:
    visible = Q(requester=user) | Q(
        run__runner=user, status__in=[QuestStatus.ACCEPTED, QuestStatus.COLLECTED, QuestStatus.COMPLETED]
    )
    reconcile_due(quests=Quest.objects.filter(visible, pk=q))
    rows = quests().filter(visible).filter(Q(requester=user) | Q(current_assignment__isnull=False))
    quest = get_object_or_404(rows, pk=q)
    active = bool(quest.current_assignment and (
        quest.status == QuestStatus.COLLECTED or (
            quest.status == QuestStatus.ACCEPTED and quest.run.status in LIVE_RUNS
            and quest.run.expires_at > timezone.now()
        )
    ))
    return {
        "quest": QuestOutput(quest).data,
        "parcelRef": quest.parcel_ref if quest.requester_id == user.pk or active else None,
        "canChat": active and not quest.on_hold,
    }


def runs() -> QuerySet[Run]:
    return with_availability(Run.objects.select_related("runner__profile"))


def run_data(user: User, resource_id: UUID) -> dict:
    return RunOutput(get_object_or_404(runs(), pk=resource_id, runner=user)).data


def discover(user: User, location_id: UUID) -> QuerySet[Run]:
    get_object_or_404(Location, pk=location_id)
    rows = Run.objects.filter(location_id=location_id)
    reconcile_due(runs=rows, quests=Quest.objects.filter(location_id=location_id))
    return (
        runs().filter(location_id=location_id, status=RunStatus.OPEN, free__gt=0)
        .exclude(runner=user).order_by("-created_at", "-pk")[:100]
    )


def my_runs(user: User) -> QuerySet[Run]:
    owned = Run.objects.filter(runner=user)
    reconcile_due(runs=owned, quests=Quest.objects.filter(run__runner=user))
    return runs().filter(runner=user).order_by("-created_at", "-pk")[:100]


def candidates(user: User, r: UUID) -> QuerySet[Quest]:
    run = owned_run(user=user, run_id=r)
    reconcile_due(
        runs=Run.objects.filter(pk=r), quests=Quest.objects.filter(location_id=run.location_id)
    )
    run = get_object_or_404(runs().select_related("location"), pk=r, runner=user)
    if run.status == RunStatus.EXPIRED or run.expires_at <= timezone.now():
        raise ApiError("EXPIRED", "This run has expired.", 410)
    if run.status != RunStatus.OPEN or not run.location.enabled:
        raise ApiError("CLOSED", "This run is closed.", 409)
    own_hold = Q(status=QuestStatus.HELD, run_id=r, hold_until__gt=Now())
    eligible = own_hold
    if run.free > 0:
        eligible |= Q(status=QuestStatus.PENDING)
    skipped = Skip.objects.filter(run_id=r, quest_id=OuterRef("pk"))
    return (
        quests().filter(
            eligible, ~Exists(skipped), location_id=run.location_id, expires_at__gt=Now(),
            on_hold=False, prepaid=True, authorized=True, requester__in=eligible_students(),
        )
        .exclude(requester=user)
        .order_by(Case(When(own_hold, then=0), default=1), "-created_at", "-pk")[:100]
    )

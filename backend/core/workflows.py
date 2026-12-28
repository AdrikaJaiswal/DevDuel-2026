"""Workflow decisions made after Phase 2A acquires the actor and replay locks."""

from collections.abc import Iterable
from datetime import datetime, timedelta
from uuid import UUID

from django.contrib.auth.models import User
from django.db.models import Q
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework.exceptions import NotFound

from .access import LinkChanged, _require_writer, lock_workflow, owned_run
from .api import ApiError, unavailable
from .authentication import is_student
from .expiry import reconcile_locked
from .models import LIVE_QUESTS, LIVE_RUNS, Assignment, Location, Quest, QuestStatus, Run, RunStatus, Skip
from .services import with_availability
from .transitions import record


def _lock(
    user: User, *, links: dict[UUID, UUID | None], runs: Iterable[UUID] = (),
    location_id: UUID | None = None,
) -> Location | None:
    """Lock discovered parents and all capacity-consuming links, then recheck discovery."""
    run_ids = set(runs) | {r for r in links.values() if r is not None}
    lock_workflow(user=user, run_ids=run_ids, quest_ids=links, include_linked=True)
    if links and dict(Quest.objects.filter(pk__in=links).values_list("pk", "run_id")) != links:
        raise LinkChanged()
    location = None
    if location_id:
        location = get_object_or_404(Location.objects.select_for_update(no_key=True), pk=location_id)
    reconcile_locked(run_ids, links.keys(), timezone.now())
    return location


def _require_locks(user: User) -> None:
    if not _require_writer(user).locked:
        raise unavailable()


def _enabled(location: Location) -> None:
    if not location.enabled:
        raise ApiError("CLOSED", "This location is closed to new pickups.", 409)


def _open_run(run_id: UUID, at: datetime) -> Run:
    run = get_object_or_404(
        with_availability(Run.objects.select_related("runner__profile", "location"), at), pk=run_id
    )
    if run.status == RunStatus.EXPIRED or run.expires_at <= at:
        raise ApiError("EXPIRED", "This run has expired.", 410)
    if run.status != RunStatus.OPEN or not is_student(run.runner):
        raise ApiError("CLOSED", "This run is closed.", 409)
    return run


def _require_slot(run: Run) -> None:
    if run.free < 1:
        raise ApiError("FULL", "Last slot taken. Choose another run or post an open request.", 409)


def prepare_ask(*, user: User, data: dict, resource_id: UUID | None) -> Quest | Location | None:
    if resource_id:
        prior = get_object_or_404(Quest, pk=resource_id, requester=user)
        _lock(user, links={prior.pk: prior.run_id})
        return get_object_or_404(Quest, pk=resource_id, requester=user)
    conflicts = Quest.objects.filter(
        Q(requester=user) | Q(parcel_ref=data["parcelRef"]), status__in=LIVE_QUESTS
    )
    target = data.get("runId")
    return _lock(
        user, links=dict(conflicts.values_list("pk", "run_id")),
        runs=[target] if target else [], location_id=data["locationId"],
    )


def ask(*, user: User, data: dict, location: Location, request_id: UUID) -> UUID:
    _require_locks(user)
    _enabled(location)
    if Quest.objects.filter(
        Q(requester=user) | Q(parcel_ref=data["parcelRef"]), status__in=LIVE_QUESTS
    ).exists():
        raise ApiError("DUPLICATE", "A live request already exists.", 409)

    at = timezone.now()
    run = None
    hold_until = None
    if "runId" in data:
        run = _open_run(data["runId"], at)
        if run.runner_id == user.pk:
            raise ApiError("SELF", "You cannot request your own run.", 403)
        if run.location_id != location.pk:
            raise ApiError("INVALID", "Run and pickup location must match.", 400,
                           {"runId": "Choose a run at this location."})
        _require_slot(run)
        hold_until = min(at + timedelta(seconds=60), run.expires_at)
    quest = Quest.objects.create(
        requester=user, location=location, parcel_ref=data["parcelRef"], size=data["size"],
        prepaid=True, authorized=True, created_at=at, expires_at=at + timedelta(minutes=30),
        status=QuestStatus.HELD if run else QuestStatus.PENDING, run=run, hold_until=hold_until,
    )
    event = record(
        actor_id=user.pk, action="ASK", new_status=quest.status, quest_id=quest.pk,
        run_id=quest.run_id, request_id=request_id,
        recipient_id=run.runner_id if run else None, kind="HELD",
    )
    event.save()
    return quest.pk


def prepare_ping(*, user: User, data: dict, resource_id: UUID | None) -> Run | Location | None:
    if resource_id:
        get_object_or_404(Run, pk=resource_id, runner=user)
        _lock(user, links={}, runs=[resource_id])
        return get_object_or_404(Run, pk=resource_id, runner=user)
    prior = Run.objects.filter(runner=user, status__in=LIVE_RUNS)
    return _lock(user, links={}, runs=prior.values_list("pk", flat=True), location_id=data["locationId"])


def ping(*, user: User, data: dict, location: Location, request_id: UUID) -> UUID:
    _require_locks(user)
    _enabled(location)
    unresolved = Assignment.objects.filter(run__runner=user, completed_at=None, released_at=None)
    if Run.objects.filter(runner=user, status__in=LIVE_RUNS).exists() or unresolved.exists():
        raise ApiError("RUN_EXISTS", "Finish your current run or outstanding pickup first.", 409)
    at = timezone.now()
    run = Run.objects.create(
        runner=user, location=location, capacity=data["capacity"], created_at=at,
        expires_at=at + timedelta(minutes=data["durationMinutes"]),
    )
    record(
        actor_id=user.pk, action="PING", new_status=run.status, run_id=run.pk,
        request_id=request_id,
    ).save()
    return run.pk


def prepare_add(*, user: User, data: dict, resource_id: UUID | None, q: UUID) -> Run:
    if resource_id is not None and resource_id != q:
        raise NotFound()
    run = owned_run(user=user, run_id=data["runId"])
    quest = get_object_or_404(Quest, pk=q)
    _lock(user, links={q: quest.run_id}, runs=[run.pk], location_id=run.location_id)
    current = get_object_or_404(Run, pk=run.pk, runner=user)
    if current.location_id != run.location_id:
        raise LinkChanged()
    return current


def add(*, user: User, data: dict, run: Run, quest_id: UUID, request_id: UUID) -> UUID:
    _require_locks(user)
    at = timezone.now()
    run = _open_run(run.pk, at)
    if run.runner_id != user.pk:
        raise NotFound()
    _enabled(run.location)
    quest = Quest.objects.select_related("requester__profile").get(pk=quest_id)
    if quest.requester_id == user.pk:
        raise ApiError("SELF", "You cannot accept your own request.", 403)
    if quest.location_id != run.location_id:
        raise ApiError("INVALID", "Run and pickup location must match.", 400,
                       {"runId": "Choose a run at this location."})
    if quest.on_hold:
        raise ApiError("ON_HOLD", "This request is on hold.", 409)
    if quest.status == QuestStatus.EXPIRED:
        raise ApiError("EXPIRED", "This request has expired.", 410)
    held = quest.status == QuestStatus.HELD
    if quest.status in (QuestStatus.ACCEPTED, QuestStatus.COLLECTED) or (
        held and quest.run_id != run.pk
    ):
        raise ApiError("TAKEN", "This request is no longer available.", 409)
    if quest.status != data["expectedStatus"]:
        raise ApiError("INVALID_STATE", "Request changed. Refresh candidates.", 409)
    if quest.expires_at <= at or (held and quest.hold_until <= at):
        raise ApiError("EXPIRED", "This request or its reservation has expired.", 410)
    if not (quest.authorized and quest.prepaid and is_student(quest.requester)):
        raise ApiError("FORBIDDEN", "This request is not eligible for pickup.", 403)
    if Skip.objects.filter(run=run, quest=quest).exists():
        raise ApiError("INVALID_STATE", "Already skipped on this run.", 409)
    if not held:
        _require_slot(run)
    previous = quest.status
    quest.status = QuestStatus.ACCEPTED
    quest.run = run
    quest.hold_until = None
    quest.save(update_fields=["status", "run", "hold_until", "updated_at"])
    Assignment.objects.create(quest=quest, run=run, accepted_at=at)
    record(
        actor_id=user.pk, action="ADD", old_status=previous, new_status=quest.status,
        quest_id=quest.pk, run_id=run.pk, request_id=request_id,
        recipient_id=quest.requester_id, kind="ACCEPTED",
    ).save()
    return quest.pk

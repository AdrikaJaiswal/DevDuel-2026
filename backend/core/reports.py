"""Participant reports are scoped to the exact current or completed assignment."""

from uuid import UUID

from django.contrib.auth.models import User
from django.db.models import Q, QuerySet
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework.exceptions import NotFound

from .access import linked_assignments, lock_workflow
from .api import ApiError
from .expiry import reconcile_locked
from .models import Assignment, Handover, Quest, Report
from .transitions import record
from .workflows import _require_locks


def _participant(user: User, q: UUID) -> QuerySet[Assignment]:
    return linked_assignments().filter(
        Q(quest__requester=user) | Q(run__runner=user), quest_id=q
    )


def prepare_report(*, user: User, data: dict, resource_id: UUID | None, q: UUID) -> Assignment:
    visible = _participant(user, q)
    if resource_id is not None:
        prior = get_object_or_404(Report, pk=resource_id, quest_id=q, reporter=user)
        visible = visible.filter(pk=prior.assignment_id)
    initial = visible.order_by("-accepted_at", "-pk").first()
    if not initial:
        if resource_id is None and Quest.objects.filter(pk=q, requester=user).exists():
            raise ApiError("INVALID_STATE", "Only assigned pickups can be reported.", 409)
        raise NotFound()
    lock_workflow(
        user=user, run_ids=[initial.run_id], quest_ids=[q],
        assignment_ids=[initial.pk], include_linked=True,
    )
    current = get_object_or_404(
        visible.select_related("run", "quest"), pk=initial.pk, run_id=initial.run_id
    )
    # A report must never move to a different assignment during a lock wait.
    Handover.objects.select_for_update().filter(assignment=current).first()
    reconcile_locked([current.run_id], [q], timezone.now())
    return current


def open_report(*, user: User, assignment: Assignment, reason: str, request_id: UUID) -> UUID:
    _require_locks(user)
    current = _participant(user, assignment.quest_id).select_related("run", "quest").filter(
        pk=assignment.pk, run_id=assignment.run_id
    ).first()
    if current is None:
        # Due uncollected work was released in the authorization savepoint.
        raise ApiError("EXPIRED", "This pickup has expired.", 410)
    quest = current.quest
    if Report.objects.filter(quest=quest, resolved_at=None).exists():
        raise ApiError("DUPLICATE", "This request already has an open report.", 409)
    if quest.on_hold:
        raise ApiError("ON_HOLD", "This request is on hold.", 409)
    report = Report.objects.create(
        quest=quest, assignment=current, reporter=user, reason=reason,
        opened_status=quest.status, opened_at=timezone.now(),
    )
    # Migration 0004 clears the generation digest in this same UPDATE.
    quest.on_hold = True
    quest.save(update_fields=["on_hold", "updated_at"])
    other = current.run.runner_id if user.pk == quest.requester_id else quest.requester_id
    record(
        actor_id=user.pk, action="REPORT", old_status=quest.status, new_status=quest.status,
        request_id=request_id, quest_id=quest.pk, run_id=current.run_id,
        recipient_id=other, kind="REPORTED",
    ).save()
    return report.pk


def receipt(*, user: User, assignment: Assignment, resource_id: UUID) -> dict:
    report = get_object_or_404(
        Report.objects.select_related("quest"), pk=resource_id, reporter=user,
        assignment=assignment, quest_id=assignment.quest_id,
    )
    if report.resolved_at is not None or not report.quest.on_hold:
        raise ApiError("INVALID_STATE", "This report is no longer open.", 409)
    return {"id": str(report.pk), "status": "OPEN"}

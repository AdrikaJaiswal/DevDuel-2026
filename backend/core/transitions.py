"""Core audit records and the transactional handoff to comms."""

import logging
from uuid import UUID

from django.apps import apps
from django.db import transaction

from .api import unavailable
from .models import Event

logger = logging.getLogger(__name__)


def record(
    *, actor_id: int | None, action: str, new_status: str, old_status: str = "",
    quest_id: UUID | None = None, run_id: UUID | None = None, request_id: UUID,
    recipient_id: int | None = None, kind: str = "", reason: str = "",
    notify_actor: bool = False,
) -> Event:
    if not transaction.get_connection().in_atomic_block:
        raise unavailable()
    recipients = (recipient_id, actor_id) if notify_actor else (recipient_id,)
    for recipient in recipients:
        if recipient is None:
            continue
        from comms.services import notify

        try:
            notify(recipient_id=recipient, kind=kind, quest_id=quest_id)
        except NotImplementedError as exc:
            # Only the exact Phase 1 sentinel is expected before comms is merged.
            # Never absorb exceptions from an installed Notice implementation.
            if (apps.get_app_config("comms").models.get("notice") is not None
                    or exc.args != ("Notice storage is pending the comms migration.",)):
                raise unavailable() from exc
            logger.warning("Comms storage pending. Recording core transition only.")
            reason = "NOTICE_PENDING"
    return Event(
        actor_id=actor_id, action=action, old_status=old_status, new_status=new_status,
        quest_id=quest_id, run_id=run_id, request_id=request_id, reason=reason,
    )

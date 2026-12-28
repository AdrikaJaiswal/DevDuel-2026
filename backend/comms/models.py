from django.conf import settings
from django.db import models

from core.models import Assignment, PublicRecord, Quest


class Message(PublicRecord):
    assignment = models.ForeignKey(Assignment, on_delete=models.PROTECT, related_name="messages")
    sender = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    body = models.CharField(max_length=300)

    class Meta:
        indexes = [models.Index(fields=["assignment", "created_at", "id"], name="message_thread_order")]


KINDS = (
    "HELD", "RELEASED", "ACCEPTED", "COLLECTED", "COMPLETED", "CANCELLED",
    "EXPIRED", "MESSAGE", "REPORTED", "RESOLVED", "RUN_ENDED",
)


class Notice(PublicRecord):
    recipient = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    quest = models.ForeignKey(Quest, null=True, blank=True, on_delete=models.PROTECT)
    kind = models.CharField(max_length=9, choices=[(kind, kind) for kind in KINDS])
    read_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        indexes = [models.Index(fields=["recipient", "created_at", "id"], name="notice_inbox_order")]
        constraints = [
            models.CheckConstraint(condition=models.Q(kind__in=KINDS), name="notice_kind")
        ]

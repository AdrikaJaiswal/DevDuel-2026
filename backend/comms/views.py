from django.shortcuts import get_object_or_404
from django.utils.timezone import now
from drf_spectacular.utils import OpenApiExample, extend_schema

from core.access import chat_assignment
from core.api import CoreView, mutation
from core.schema import ACCEPTED, EXAMPLE_TIME, RETRY, envelope
from core.serializers import StrictInputSerializer
from core.workflow_views import EMPTY, WRITE, responses

from . import services
from .models import Message, Notice
from .pagination import page, query
from .serializers import (
    MessageOutput, MessagePage, NoticeOutput, NoticePage, PageQuery, SendInput, ThreadQuery,
)


SEND = {"assignmentId": ACCEPTED["assignmentId"], "body": "Near the pickup desk."}
MESSAGE = {
    **SEND, "id": "a707a707-1234-4134-9123-000000000007",
    "sender": ACCEPTED["requester"], "createdAt": EXAMPLE_TIME,
}
NOTICE = {
    "id": "b808b808-1234-4134-9123-000000000008", "questId": ACCEPTED["id"],
    "kind": "MESSAGE", "createdAt": EXAMPLE_TIME, "read": False,
}


class Messages(CoreView):
    accepts_query = True
    serializer_class = SendInput

    @extend_schema(parameters=[ThreadQuery], responses=responses(
        envelope("MessagePageResponse", "data", MessagePage()), {"items": [MESSAGE], "next": None}))
    def get(self, request, q):
        params = query(request, ThreadQuery)
        assignment = chat_assignment(
            user=request.user, quest_id=q, assignment_id=params["assignmentId"]
        )
        rows = Message.objects.filter(assignment=assignment).select_related("sender__profile")
        return page(rows, MessageOutput, f"thread.{assignment.pk}", params.get("before"))

    @extend_schema(
        request=SendInput, parameters=[*WRITE, RETRY],
        examples=[OpenApiExample("Send a message", request_only=True, value=SEND)],
        responses=responses(
            envelope("MessageResponse", "data", MessageOutput()), MESSAGE, status=201,
            errors={403: "CSRF", 409: "KEY_REUSED", 429: "LIMITED"}),
    )
    @mutation("chat")
    def post(self, request, q, *, data, access):
        message = Message.objects.create(assignment=access, sender=request.user, body=data["body"])
        requester, runner = access.quest.requester_id, access.run.runner_id
        services.notify(recipient_id=runner if request.user.pk == requester else requester,
                        kind="MESSAGE", quest_id=q)
        return message.pk

    def mutation_data(self, *, user, access, resource_id):
        row = get_object_or_404(Message, pk=resource_id, assignment=access, sender=user)
        return MessageOutput(row).data


class Notifications(CoreView):
    accepts_query = True

    @extend_schema(parameters=[PageQuery], responses=responses(
        envelope("NoticePageResponse", "data", NoticePage()), {"items": [NOTICE], "next": None}))
    def get(self, request):
        params = query(request, PageQuery)
        rows = Notice.objects.filter(recipient=request.user)
        return page(rows, NoticeOutput, f"inbox.{request.user.pk}", params.get("before"))


class ReadNotice(CoreView):
    serializer_class = StrictInputSerializer
    notice_queryset = Notice.objects.all()

    @extend_schema(request=EMPTY, parameters=WRITE, responses=responses(
        envelope("NoticeResponse", "data", NoticeOutput()), NOTICE | {"read": True},
        errors={403: "CSRF", 409: "KEY_REUSED"}))
    @mutation("notice.read")
    def post(self, request, n, *, data, access):
        if access.read_at is None:
            access.read_at = now()
            access.save(update_fields=["read_at"])
        return access.pk

    def mutation_data(self, *, user, access, resource_id):
        return NoticeOutput(access).data

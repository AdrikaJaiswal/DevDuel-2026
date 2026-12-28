from uuid import UUID

from django.views.decorators.debug import sensitive_variables
from drf_spectacular.utils import OpenApiExample, OpenApiParameter, OpenApiResponse, extend_schema
from rest_framework.views import APIView

from . import custody, schema, workflow_reads as reads, workflows
from .api import ApiError, mutation, ok
from .workflow_serializers import (
    AddInput, AskInput, CollectInput, Issuance, IssueInput, PingInput, PublicId, QuestDetail,
    QuestOutput, RunOutput, VerifyInput,
)

KEY = OpenApiParameter(
    "Idempotency-Key", UUID, OpenApiParameter.HEADER, required=True,
    description="Fresh UUID per intent. Reuse it and the original body when retrying.",
)
WRITE = [schema.CSRF, KEY]
QUEST = schema.envelope("QuestResponse", "data", QuestOutput())
QUESTS = schema.envelope("QuestListResponse", "data", QuestOutput(many=True))
DETAIL = schema.envelope("QuestDetailResponse", "data", QuestDetail())
LOCATION = "a101a101-1234-4134-9123-000000000001"


def responses(output, *, status=200, errors=None):
    codes = {400: "INVALID", 401: "LOGIN_REQUIRED", 404: "NOT_FOUND", 503: "UNAVAILABLE"}
    codes.update(errors or {})
    return {
        status: output,
        **{code: OpenApiResponse(response=schema.ERROR, description=description)
           for code, description in codes.items()},
    }


def param(request, name):
    params = request.query_params
    if set(params) != {name} or len(params.getlist(name)) != 1:
        raise ApiError("INVALID", "Check the query parameters.", 400, {name: "Required once."})
    return params[name]


class AskView(APIView):
    serializer_class = AskInput
    authorize_mutation = staticmethod(workflows.prepare_ask)

    @extend_schema(
        summary="Ask for pickup, optionally reserving a specific run",
        request=AskInput, parameters=[*WRITE, schema.RETRY],
        examples=[OpenApiExample("Open request", request_only=True, value={
            "locationId": LOCATION, "parcelRef": "PKG-DEMO1", "size": "SMALL",
            "prepaid": True, "authorized": True,
        })],
        responses=responses(QUEST, status=201, errors={
            403: "CSRF, SELF", 409: "DUPLICATE, FULL, CLOSED, KEY_REUSED",
            410: "EXPIRED", 429: "LIMITED",
        }),
    )
    @mutation("ask", status=201)
    def post(self, request, *, data, access):
        return workflows.ask(
            user=request.user, data=data, location=access,
            request_id=UUID(request.headers["Idempotency-Key"]),
        )

    def mutation_data(self, *, user, access, resource_id):
        return reads.quest_data(user, resource_id)


class MyQuestsView(APIView):
    @extend_schema(
        summary="My requests or runner history",
        parameters=[OpenApiParameter("as", str, enum=["requester", "runner"], required=True)],
        responses=responses(QUESTS),
    )
    def get(self, request):
        return ok(QuestOutput(reads.mine(request.user, param(request, "as")), many=True).data)


class QuestDetailView(APIView):
    @extend_schema(summary="Participant-only quest details", responses=responses(DETAIL))
    def get(self, request, q: UUID):
        return ok(reads.detail(request.user, q))


RUN = schema.envelope("RunResponse", "data", RunOutput())
RUNS = schema.envelope("RunListResponse", "data", RunOutput(many=True))


class RunsView(APIView):
    serializer_class = PingInput
    authorize_mutation = staticmethod(workflows.prepare_ping)

    @extend_schema(
        summary="Available runs at a pickup location, excluding your own",
        parameters=[OpenApiParameter("locationId", UUID, required=True)],
        responses=responses(RUNS),
    )
    def get(self, request):
        location_id = PublicId().run_validation(param(request, "locationId"))
        return ok(RunOutput(reads.discover(request.user, location_id), many=True).data)

    @extend_schema(
        summary="Ping to offer pickup capacity",
        parameters=[*WRITE, schema.RETRY], request=PingInput,
        examples=[OpenApiExample("Offer pickup", request_only=True, value={
            "locationId": LOCATION, "capacity": 2, "durationMinutes": 10,
        })],
        responses=responses(RUN, status=201, errors={
            403: "CSRF", 409: "RUN_EXISTS, CLOSED, KEY_REUSED", 429: "LIMITED",
        }),
    )
    @mutation("ping", status=201)
    def post(self, request, *, data, access):
        return workflows.ping(
            user=request.user, data=data, location=access,
            request_id=UUID(request.headers["Idempotency-Key"]),
        )

    def mutation_data(self, *, user, access, resource_id):
        return reads.run_data(user, resource_id)


class MyRunsView(APIView):
    @extend_schema(summary="My current and recent runs", responses=responses(RUNS))
    def get(self, request):
        return ok(RunOutput(reads.my_runs(request.user), many=True).data)


class CandidatesView(APIView):
    @extend_schema(
        summary="Eligible pickup previews with this run's holds first",
        responses=responses(QUESTS, errors={409: "CLOSED", 410: "EXPIRED"}),
    )
    def get(self, request, r: UUID):
        return ok(QuestOutput(reads.candidates(request.user, r), many=True).data)


class AddView(APIView):
    serializer_class = AddInput
    authorize_mutation = staticmethod(workflows.prepare_add)

    @extend_schema(
        summary="Accept a pending request or convert your own reservation",
        parameters=WRITE, request=AddInput,
        examples=[OpenApiExample("Accept candidate", request_only=True, value={
            "runId": "b202b202-1234-4134-9123-000000000002", "expectedStatus": "PENDING",
        })],
        responses=responses(QUEST, errors={
            403: "CSRF, SELF, FORBIDDEN",
            409: "TAKEN, FULL, CLOSED, INVALID_STATE, ON_HOLD, KEY_REUSED", 410: "EXPIRED",
        }),
    )
    @mutation("add")
    def post(self, request, q: UUID, *, data, access):
        return workflows.add(
            user=request.user, data=data, run=access, quest_id=q,
            request_id=UUID(request.headers["Idempotency-Key"]),
        )

    def mutation_data(self, *, user, access, resource_id):
        return reads.accepted_data(user, access, resource_id)


class RunnerCustodyView(APIView):
    authorize_mutation = staticmethod(custody.prepare_runner)

    def mutation_data(self, *, user, access, resource_id):
        return reads.accepted_data(user, access.run, resource_id)


class CollectView(RunnerCustodyView):
    serializer_class = CollectInput

    @extend_schema(
        summary="Confirm authorized pickup for the current assignment",
        description="The assigned runner must confirm permission before the run deadline.",
        parameters=WRITE, request=CollectInput,
        responses=responses(QUEST, errors={
            403: "CSRF, FORBIDDEN", 409: "INVALID_STATE, CLOSED, ON_HOLD, KEY_REUSED",
            410: "EXPIRED",
        }),
    )
    @mutation("collect")
    def post(self, request, q: UUID, *, data, access):
        return custody.collect(request.user, access, UUID(request.headers["Idempotency-Key"]))


class CodeView(APIView):
    serializer_class = IssueInput
    authorize_mutation = staticmethod(custody.prepare_issue)

    @extend_schema(
        summary="Issue a five-minute handover code to the requester",
        description=(
            "Send {} at physical handover. Only the first successful response reveals the code. "
            "A new key may replace it after 30 seconds. Replacement preserves failed attempts."
        ),
        parameters=[*WRITE, schema.RETRY],
        request={"application/json": {"type": "object", "additionalProperties": False}},
        responses=responses(schema.envelope("IssuanceResponse", "data", Issuance()), errors={
            403: "CSRF", 409: "INVALID_STATE, ON_HOLD, CODE_ALREADY_ISSUED, KEY_REUSED",
            429: "LIMITED",
        }),
    )
    @mutation("code")
    def post(self, request, q: UUID, *, data, access):
        return custody.issue(request.user, access, UUID(request.headers["Idempotency-Key"]))


class VerifyView(RunnerCustodyView):
    serializer_class = VerifyInput

    @extend_schema(
        summary="Confirm handover and complete the assigned pickup",
        description=(
            "Send the six ASCII digits as a string. Five incorrect checks block verification "
            "for ten minutes. Retry the same intent with its original key and body."
        ),
        parameters=[*WRITE, schema.RETRY], request=VerifyInput,
        responses=responses(QUEST, errors={
            403: "CSRF", 409: "INVALID_STATE, ON_HOLD, CODE_INVALID, KEY_REUSED",
            410: "CODE_EXPIRED", 429: "LIMITED",
        }),
    )
    @mutation("verify")
    @sensitive_variables()
    def post(self, request, q: UUID, *, data, access):
        return custody.verify(
            request.user, access, data["code"], UUID(request.headers["Idempotency-Key"])
        )

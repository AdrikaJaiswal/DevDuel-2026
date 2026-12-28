"""OpenAPI response envelopes and examples for the implemented operations."""

from drf_spectacular.authentication import SessionScheme
from drf_spectacular.utils import OpenApiExample, OpenApiParameter, OpenApiResponse, inline_serializer
from rest_framework import serializers

from .serializers import ErrorSerializer, HealthSerializer, LocationSerializer, SessionSerializer


class StudentSessionScheme(SessionScheme):
    target_class = "core.authentication.StudentSessionAuthentication"


def envelope(name, key, serializer):
    return inline_serializer(name, fields={key: serializer, "serverTime": serializers.DateTimeField()})


ERROR = envelope("ErrorResponse", "error", ErrorSerializer())
HEALTH = envelope("HealthResponse", "data", HealthSerializer())
SESSION = envelope("SessionResponse", "data", SessionSerializer())
LOCATIONS = envelope("LocationsResponse", "data", LocationSerializer(many=True))

ERRORS = {
    400: ("INVALID", "Check the submitted fields."),
    401: ("LOGIN_REQUIRED", "Please sign in."),
    403: ("CSRF", "Refresh the session and try again."),
    429: ("LIMITED", "Too many attempts. Try again later."),
    503: ("UNAVAILABLE", "Service temporarily unavailable."),
}
CSRF = OpenApiParameter(
    "X-CSRFToken", str, OpenApiParameter.HEADER, required=True, default="automatic-in-swagger",
    description="Latest session csrfToken. In Swagger the browser cookie supplies this value.",
)
RETRY = OpenApiParameter(
    "Retry-After", int, OpenApiParameter.HEADER, response=[429],
    description="Wait this many seconds before retrying.",
)
EXAMPLE_TIME = "2026-12-28T12:00:00Z"
EXAMPLE_USER = {"id": "804aadaf-0eee-464b-89de-168ed6bd4097", "alias": "Amber Kite"}
ANONYMOUS = {"user": None, "csrfToken": "<fresh token>"}
SIGNED_IN = {"user": EXAMPLE_USER, "csrfToken": "<fresh token>"}


def responses(serializer, example, *errors):
    result = {
        200: OpenApiResponse(
            response=serializer,
            examples=[OpenApiExample("Success", value={"data": example, "serverTime": EXAMPLE_TIME})],
        )
    }
    for status in errors:
        code, message = ERRORS[status]
        result[status] = OpenApiResponse(
            response=ERROR, description=message,
            examples=[OpenApiExample(code, value={
                "error": {"code": code, "message": message, "fields": {}},
                "serverTime": EXAMPLE_TIME,
            }, status_codes=[str(status)])],
        )
    return result

import re
import unicodedata

from drf_spectacular.utils import extend_schema_field
from rest_framework import serializers

from core.access import public_user
from core.serializers import PublicUserSerializer, StrictInputSerializer
from core.workflow_serializers import PublicId

from .models import KINDS


class PageQuery(StrictInputSerializer):
    before = serializers.CharField(required=False, max_length=256, trim_whitespace=False)


class ThreadQuery(PageQuery):
    assignmentId = PublicId()


UNSAFE = re.compile(
    r"\d(?:[\s().+-]*\d){3}|\d(?:[\W_]*\d){5}|@|://|\b(?:tel|sms|mailto|whatsapp):"
    r"|\b[\w-]+\.[a-z]{2,}\b|<\s*[/!?a-z]|[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]",
    re.I,
)


class SendInput(StrictInputSerializer):
    assignmentId = PublicId()
    body = serializers.CharField(min_length=1, max_length=300)

    def validate_body(self, value):
        normalized = unicodedata.normalize("NFKC", value)
        if (not isinstance(self.initial_data["body"], str) or UNSAFE.search(normalized)
                or any(unicodedata.category(c) == "Cf" for c in normalized)):
            raise serializers.ValidationError("Use plain text without codes or contact details.")
        return value


class MessageOutput(serializers.Serializer):
    id = serializers.UUIDField()
    assignmentId = serializers.UUIDField(source="assignment_id")
    sender = serializers.SerializerMethodField()
    body = serializers.CharField()
    createdAt = serializers.DateTimeField(source="created_at")

    @extend_schema_field(PublicUserSerializer)
    def get_sender(self, message):
        return public_user(message.sender)


class NoticeOutput(serializers.Serializer):
    id = serializers.UUIDField()
    questId = serializers.UUIDField(source="quest_id", allow_null=True)
    kind = serializers.ChoiceField(choices=KINDS)
    createdAt = serializers.DateTimeField(source="created_at")
    read = serializers.SerializerMethodField()

    def get_read(self, notice) -> bool:
        return notice.read_at is not None


class MessagePage(serializers.Serializer):
    items = MessageOutput(many=True)
    next = serializers.CharField(allow_null=True)


class NoticePage(serializers.Serializer):
    items = NoticeOutput(many=True)
    next = serializers.CharField(allow_null=True)

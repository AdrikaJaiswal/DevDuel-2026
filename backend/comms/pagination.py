from datetime import datetime
from uuid import UUID

from django.core import signing
from django.db.models import Q

from core.api import ApiError, ok


def query(request, serializer):
    params = request.query_params
    if any(len(values) != 1 for _, values in params.lists()):
        raise ApiError("INVALID", "Supply each parameter once.", 400)
    form = serializer(data=params.dict())
    form.is_valid(raise_exception=True)
    return form.validated_data


def page(rows, serializer, scope, before):
    salt = f"comms.page.{scope}"
    if before is not None:
        try:
            timestamp, identifier = signing.loads(before, salt=salt)
            at, pk = datetime.fromisoformat(timestamp), UUID(identifier)
        except (signing.BadSignature, ValueError):
            raise ApiError("INVALID", "Invalid cursor.", 400, {"before": "Invalid cursor."}) from None
        rows = rows.filter(Q(created_at__lt=at) | Q(created_at=at, pk__lt=pk))

    batch = list(rows.order_by("-created_at", "-id")[:31])
    cursor = None
    if len(batch) > 30:
        batch.pop()
        last = batch[-1]
        cursor = signing.dumps([last.created_at.isoformat(), str(last.pk)], salt=salt)
    return ok({"items": serializer(batch, many=True).data, "next": cursor})

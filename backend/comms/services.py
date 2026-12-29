from .models import Notice


def notify(*, recipient_id, kind, quest_id=None):
    """Persist one notice in the caller's transaction. Let failures abort the effect."""
    return Notice.objects.create(recipient_id=recipient_id, kind=kind, quest_id=quest_id)

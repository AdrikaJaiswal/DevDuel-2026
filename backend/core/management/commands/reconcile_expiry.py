from django.core.management.base import BaseCommand

from core.expiry import reconcile_due
from core.models import Quest, Run


class Command(BaseCommand):
    help = "Reconcile elapsed intake, hold and unassigned quest deadlines."

    def handle(self, *args, **options):
        count = reconcile_due(runs=Run.objects.all(), quests=Quest.objects.all())
        self.stdout.write(f"Reconciled {count} transitions.")

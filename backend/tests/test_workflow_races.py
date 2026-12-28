"""Contend at the first common PostgreSQL lock, using independent HTTP sessions."""

from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from threading import Barrier, Event as ThreadEvent
from unittest.mock import patch
from uuid import uuid4

from django.contrib.auth.models import User
from django.db import connection, transaction
from django.test import TransactionTestCase, override_settings
from django.utils.timezone import now

from core.models import Assignment, Event, Location, LoginWindow, Profile, Quest, Replay, Run
from core.services import location_summaries
from .test_mutation_races import worker
from .test_mutations import send, student_client
from .test_workflows import ASK, PING, accept_body, accept_url, ask_body, ping_body


@override_settings(DEMO_MODE=True)
class WorkflowRaces(TransactionTestCase):
    def setUp(self):
        self.notify = self.enterContext(patch("comms.services.notify"))
        self.gate = Location.objects.create(name="Gate")
        self.a, self.b, self.r, self.s = [
            User.objects.create_user(name)
            for name in ("requester_1", "requester_2", "runner_1", "runner_2")
        ]
        for user in (self.a, self.b, self.r, self.s):
            Profile.objects.create(user=user, alias="Synthetic", is_demo=True)

    def offer(self, runner):
        return Run.objects.create(
            runner=runner, location=self.gate, capacity=1, expires_at=now() + timedelta(minutes=10)
        )

    def pending(self, user, label):
        return Quest.objects.create(
            requester=user, location=self.gate, parcel_ref=label, size="SMALL",
            prepaid=True, authorized=True, expires_at=now() + timedelta(minutes=30),
        )

    def race(self, left, right, *, at_run=False):
        self.assertEqual(connection.vendor, "postgresql")
        barrier = Barrier(2, timeout=10)
        pids = set()

        def intercept(execute, sql, params, many, context):
            # On a linkage retry the backend has already passed the barrier.
            pid = context["connection"].connection.info.backend_pid
            target = ('FROM "core_run"' in sql and 'FOR UPDATE' in sql) if at_run else (
                sql.startswith('INSERT INTO "core_replay"')
            )
            if target and pid not in pids:
                pids.add(pid)
                barrier.wait()
            return execute(sql, params, many, context)

        calls = [
            (student_client(user), key, body, path, intercept)
            for user, key, body, path in (left, right)
        ]
        with ThreadPoolExecutor(max_workers=2) as pool:
            futures = [pool.submit(worker, *args) for args in calls]
            responses = [future.result(timeout=20) for future in futures]
        self.assertEqual(len(pids), 2)
        return sorted(responses, key=lambda response: response.status_code)

    def assert_conflict(self, pair, success, conflict):
        self.assertEqual([r.status_code for r in pair], [success, 409])
        self.assertEqual(pair[1].json()["error"]["code"], conflict)
        self.assertEqual(Replay.objects.count(), 1)
        self.assertEqual(Event.objects.count(), 1)
        return pair[0].json()["data"]

    def test_two_requesters_last_reservation(self):
        run = self.offer(self.r)
        body = ask_body(self.gate, runId=str(run.pk))
        pair = self.race(
            (self.a, uuid4(), body, ASK),
            (self.b, uuid4(), body | {"parcelRef": "PKG-OPEN2"}, ASK), at_run=True,
        )
        winner = self.assert_conflict(pair, 201, "FULL")
        quest = Quest.objects.get()
        self.assertEqual((str(quest.pk), quest.status, quest.run), (winner["id"], "HELD", run))
        self.assertGreater(quest.hold_until, now())
        self.assertFalse(Assignment.objects.exists())
        self.assertEqual(location_summaries()[0]["openSlots"], 0)
        self.notify.assert_called_once()

    def test_two_runners_same_pending_quest(self):
        first, second = self.offer(self.r), self.offer(self.s)
        quest = self.pending(self.a, "PKG-RACE1")
        path = accept_url(quest)
        pair = self.race(
            (self.r, uuid4(), accept_body(first), path),
            (self.s, uuid4(), accept_body(second), path), at_run=True,
        )
        winner = self.assert_conflict(pair, 200, "TAKEN")
        quest.refresh_from_db()
        assignment = Assignment.objects.get()
        self.assertEqual((assignment.quest_id, assignment.run_id), (quest.pk, quest.run_id))
        self.assertEqual((quest.status, str(quest.run_id)), ("ACCEPTED", winner["runId"]))
        self.assertEqual(str(assignment.pk), winner["assignmentId"])
        loser = Run.objects.exclude(pk=quest.run_id).get()
        self.assertEqual((loser.status, loser.capacity), ("OPEN", 1))
        self.assertFalse(loser.quests.exists())
        self.assertEqual(location_summaries()[0]["openSlots"], 1)
        self.notify.assert_called_once()

    def test_two_adds_last_slot_across_runner_sessions(self):
        run = self.offer(self.r)
        first, second = self.pending(self.a, "PKG-RACE1"), self.pending(self.b, "PKG-RACE2")
        pair = self.race(
            (self.r, uuid4(), accept_body(run), accept_url(first)),
            (self.r, uuid4(), accept_body(run), accept_url(second)),
        )
        winner = self.assert_conflict(pair, 200, "FULL")
        self.assertEqual(str(Assignment.objects.get().quest_id), winner["id"])
        self.assertEqual(Quest.objects.filter(status="PENDING", run=None).count(), 1)
        self.assertEqual(run.quests.get().status, "ACCEPTED")
        self.assertEqual(location_summaries()[0]["openSlots"], 0)

    def test_reservation_and_add_cannot_both_use_last_slot(self):
        run = self.offer(self.r)
        quest = self.pending(self.a, "PKG-RACE1")
        pair = self.race(
            (self.r, uuid4(), accept_body(run), accept_url(quest)),
            (self.b, uuid4(), ask_body(self.gate, runId=str(run.pk)), ASK), at_run=True,
        )
        status = pair[0].status_code
        self.assertIn(status, (200, 201))
        winner = self.assert_conflict(pair, status, "FULL")
        self.assertEqual(str(run.quests.get().pk), winner["id"])
        self.assertEqual(Assignment.objects.count(), int(status == 200))
        self.assertEqual(location_summaries()[0]["openSlots"], 0)

    def test_duplicate_ping_one_effect_and_one_attempt(self):
        request = (self.r, uuid4(), ping_body(self.gate), PING)
        first, second = self.race(request, request)
        self.assertEqual([first.status_code, second.status_code], [201, 201])
        self.assertEqual(first.json()["data"], second.json()["data"])
        self.assertEqual(len(LoginWindow.objects.get().attempts), 1)
        for model in (Run, Replay, Event):
            self.assertEqual(model.objects.count(), 1)

    def test_distinct_actors_duplicate_reference(self):
        body = ask_body(self.gate)
        pair = self.race((self.a, uuid4(), body, ASK), (self.b, uuid4(), body, ASK))
        winner = self.assert_conflict(pair, 201, "DUPLICATE")
        self.assertEqual(str(Quest.objects.get().pk), winner["id"])
        self.assertEqual(LoginWindow.objects.count(), 2)

    def test_last_ping_attempt_shared_by_concurrent_sessions(self):
        client = student_client(self.r)
        closed = Location.objects.create(name="Closed", enabled=False)
        for _ in range(4):
            self.assertEqual(send(client, uuid4(), ping_body(closed), PING).status_code, 409)
        body = ping_body(self.gate)
        winner, limited = self.race((self.r, uuid4(), body, PING), (self.r, uuid4(), body, PING))
        self.assertEqual((winner.status_code, limited.status_code), (201, 429))
        self.assertEqual(limited.json()["error"]["code"], "LIMITED")
        self.assertEqual(len(LoginWindow.objects.get().attempts), 5)
        self.assertEqual(Run.objects.count(), 1)
        self.assertEqual(Replay.objects.count(), 1)

    def test_add_rechecks_cutoff_after_waiting_for_run(self):
        run = self.offer(self.r)
        quest = self.pending(self.a, "PKG-RACE1")
        client = student_client(self.r)
        waiting = ThreadEvent()

        def intercept(execute, sql, params, many, context):
            if 'FROM "core_run"' in sql and "FOR UPDATE" in sql:
                waiting.set()
            return execute(sql, params, many, context)

        with ThreadPoolExecutor(max_workers=1) as pool:
            with transaction.atomic():
                Run.objects.select_for_update().get(pk=run.pk)
                future = pool.submit(
                    worker, client, uuid4(), accept_body(run), accept_url(quest), intercept
                )
                self.assertTrue(waiting.wait(10))
                Run.objects.filter(pk=run.pk).update(expires_at=now())
            response = future.result(timeout=15)
        self.assertEqual(response.status_code, 410)
        self.assertEqual(response.json()["error"]["code"], "EXPIRED")
        self.assertEqual(Run.objects.get().status, "EXPIRED")
        self.assertEqual(Quest.objects.get().status, "PENDING")
        self.assertEqual(Event.objects.get().action, "EXPIRE_RUN")
        self.assertFalse(Assignment.objects.exists())
        self.assertFalse(Replay.objects.exists())

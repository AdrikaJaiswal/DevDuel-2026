from datetime import timedelta
from unittest.mock import patch
from uuid import uuid4

from django.db import OperationalError
from django.test import TransactionTestCase, override_settings
from django.utils.timezone import now

from core import staff
from core.expiry import reconcile_due
from core.models import Assignment, Quest, Replay, Run
from tests import test_mutation_races as races
from tests.support import API, FoundationCase
from tests.test_mutations import send, student_client
from tests.test_reports import operator
from tests.test_workflows import ASK, accept_body, accept_url, ask_body

from .models import Message, Notice

INBOX = API + "notifications"


class ChatTests(FoundationCase):
    def setUp(self):
        self.run = self.make_run()
        self.quest = self.make_quest(run=self.run, status="ACCEPTED")
        self.assignment = Assignment.objects.create(run=self.run, quest=self.quest)
        self.path = f"{ASK}/{self.quest.pk}/messages"
        self.params = {"assignmentId": str(self.assignment.pk)}
        self.data = self.params | {"body": "  Near the gate  "}
        self.a = student_client(self.requester)
        self.r = student_client(self.runner)
        self.b = student_client(self.other)
        self.key = uuid4()

    def test_strict_posts(self):
        self.envelope(send(self.a, self.key, self.data, self.path + "?before=x"), 400, "INVALID")
        duplicate = '{"assignmentId":"%s","body":"Hi","body":"Hi"}' % self.assignment.pk
        self.envelope(send(self.a, self.key, duplicate, self.path), 400, "INVALID")
        notice = Notice.objects.create(recipient=self.requester, kind="RUN_ENDED")
        self.envelope(send(self.a, self.key, "", f"{INBOX}/{notice.pk}/read"), 400, "INVALID")
        notice.refresh_from_db()
        self.assertIsNone(notice.read_at)
        self.assertFalse(Message.objects.exists())

    def fail_second_notice(self):
        insert = Notice.objects.create

        def fail(**kwargs):
            if Notice.objects.filter(kind=kwargs["kind"]).exists():
                raise OperationalError
            return insert(**kwargs)

        return patch.object(Notice.objects, "create", side_effect=fail)

    def collect(self):
        path = f"{ASK}/{self.quest.pk}"
        self.envelope(send(self.r, uuid4(), self.params | {"authorized": True}, path + "/collect"))
        return path

    def test_completion_rolls_back_both_notices(self):
        path = self.collect()
        issued = self.envelope(send(self.a, uuid4(), {}, path + "/code"))
        body = self.params | {"code": issued["code"]}
        with self.fail_second_notice():
            self.envelope(send(self.r, self.key, body, path + "/verify"), 503, "UNAVAILABLE")
        self.assertFalse(Notice.objects.filter(kind="COMPLETED").exists())
        self.quest.refresh_from_db()
        self.assertEqual(self.quest.status, "COLLECTED")
        self.envelope(send(self.r, self.key, body, path + "/verify"))
        self.assertCountEqual(Notice.objects.filter(kind="COMPLETED").values_list("recipient_id", flat=True),
                              [self.requester.pk, self.runner.pk])

    def test_staff_return_and_resolution_rollback(self):
        path = self.collect()
        self.envelope(send(self.a, self.key, self.data, self.path), 201)
        report = self.envelope(send(self.a, uuid4(), {"reason": "UNSAFE"}, path + "/report"), 201)
        self.blocked(self.a)
        actor = operator()
        form = staff.ResolutionForm({"outcome": "RETURN", "reason": "Return confirmed",
                                     "evidence": "Synthetic desk record"})
        with self.fail_second_notice(), self.assertRaises(OperationalError):
            staff.resolve_report(actor, report["id"], form)
        self.assertFalse(Notice.objects.filter(kind="RESOLVED").exists())
        self.quest.refresh_from_db()
        self.assertTrue(self.quest.on_hold)
        staff.resolve_report(actor, report["id"], form)
        self.assignment.refresh_from_db()
        self.assertIsNotNone(self.assignment.returned_at)
        self.assertCountEqual(Notice.objects.filter(kind="RESOLVED").values_list("recipient_id", flat=True),
                              [self.requester.pk, self.runner.pk])
        self.blocked(self.a)
        self.blocked(self.r)

    def test_send_retry_and_privacy(self):
        first = self.envelope(send(self.a, self.key, self.data, self.path), 201)
        self.assertEqual(set(first), {"id", "body", "assignmentId", "sender", "createdAt"})
        self.assertEqual(first["sender"], {"id": str(self.requester.profile.pk), "alias": "Sun"})
        self.assertEqual(first["body"], "Near the gate")
        self.assertEqual(first, self.envelope(send(self.a, self.key, self.data, self.path), 201))
        self.envelope(send(self.a, self.key, self.data | {"body": "Here"}, self.path), 409, "KEY_REUSED")
        self.assertEqual(self.envelope(self.r.get(self.path, self.params))["items"], [first])
        self.assertEqual(Notice.objects.get().recipient, self.runner)
        self.blocked(self.b)
        self.envelope(send(self.r, uuid4(), self.data, self.path), 201)
        self.assertEqual(Notice.objects.filter(recipient=self.requester).count(), 1)

    def blocked(self, client):
        self.envelope(client.get(self.path, self.params), 404, "NOT_FOUND")
        for key in (self.key, uuid4()):
            self.envelope(send(client, key, self.data, self.path), 404, "NOT_FOUND")

    def test_replacement(self):
        self.envelope(send(self.a, self.key, self.data, self.path), 201)
        self.envelope(send(self.r, self.key, self.data, self.path), 201)
        Message.objects.bulk_create([
            Message(assignment=self.assignment, sender=self.runner, body="Hi") for _ in range(29)
        ])
        cursor = self.envelope(self.a.get(self.path, self.params))["next"]
        self.assertTrue(cursor)
        Assignment.objects.update(released_at=now(), release_reason="RUN_EXPIRED")
        run = self.make_run(runner=self.other)
        Quest.objects.update(run=run)
        new = Assignment.objects.create(quest=self.quest, run=run)
        for client in (self.a, self.r, self.b):
            self.blocked(client)
        params = {"assignmentId": str(new.pk)}
        self.assertEqual(self.envelope(self.b.get(self.path, params))["items"], [])
        self.envelope(self.a.get(self.path, params | {"before": cursor}), 400, "INVALID")
        self.envelope(self.a.get(INBOX, {"before": cursor}), 400, "INVALID")
        self.envelope(self.r.get(self.path, params), 404, "NOT_FOUND")

    def test_expiry_collection_dispute_and_completion(self):
        self.envelope(send(self.a, self.key, self.data, self.path), 201)
        Run.objects.update(created_at=now() - timedelta(hours=1), expires_at=now())
        self.blocked(self.a)
        Assignment.objects.update(collected_at=now())
        Quest.objects.update(status="COLLECTED")
        self.envelope(send(self.a, self.key, self.data, self.path), 201)
        Quest.objects.update(on_hold=True)
        self.blocked(self.a)
        Quest.objects.update(on_hold=False, status="COMPLETED")
        Assignment.objects.update(completed_at=now())
        self.blocked(self.a)

    def test_mismatch_and_invalid_input(self):
        other = self.make_quest(requester=self.other, parcel_ref="PKG-OTHER")
        path = f"{ASK}/{other.pk}/messages"
        self.envelope(self.r.get(path, self.params), 404, "NOT_FOUND")
        self.envelope(send(self.r, self.key, self.data, path), 404, "NOT_FOUND")
        for params in ({}, {"assignmentId": "x"}, self.params | {"extra": "x"}):
            self.envelope(self.a.get(self.path, params), 400, "INVALID")
        for body in (" ", "a"*301, 1, None, "a@b.test", "https://example.test",
                     "123456", "1 2 3 4 5 6", "123_456", "12/34/56", "+00 (000) 000-0000",
                     "<b>hi</b>", "a\x00b"):
            self.envelope(send(self.a, uuid4(), self.params | {"body": body}, self.path), 400, "INVALID")
        for extra in ({"sender": "x"}, {"assignmentId": 1}):
            self.envelope(send(self.a, uuid4(), self.data | extra, self.path), 400, "INVALID")
        self.assertFalse(Message.objects.exists())
        self.envelope(send(self.a, self.key, self.params | {"body": "x"*300}, self.path), 201)

    def test_csrf_and_throttle(self):
        self.a.defaults.clear()
        self.envelope(send(self.a, self.key, self.data, self.path), 403, "CSRF")
        for _ in range(20):
            self.envelope(send(self.r, uuid4(), self.data, self.path), 201)
        response = send(self.r, uuid4(), self.data, self.path)
        self.envelope(response, 429, "LIMITED")
        self.assertGreater(int(response["Retry-After"]), 0)
        self.assertEqual(Notice.objects.count(), 20)

    def test_rollback(self):
        with patch.object(Notice.objects, "create", side_effect=OperationalError):
            self.envelope(send(self.a, self.key, self.data, self.path), 503, "UNAVAILABLE")
        self.assertFalse(Message.objects.exists())
        self.assertFalse(Replay.objects.exists())
        self.envelope(send(self.a, self.key, self.data, self.path), 201)
        self.assertEqual(Notice.objects.count(), 1)

    def test_read_once(self):
        self.envelope(send(self.a, self.key, self.data, self.path), 201)
        row = Notice.objects.get()
        path = f"{INBOX}/{row.pk}/read"
        self.assertEqual(self.envelope(self.a.get(INBOX))["items"], [])
        item, = self.envelope(self.r.get(INBOX))["items"]
        self.assertEqual(item, {"id": str(row.pk), "questId": str(self.quest.pk),
                                "kind": "MESSAGE", "createdAt": item["createdAt"], "read": False})
        self.envelope(send(self.a, self.key, {}, path), 404, "NOT_FOUND")
        self.envelope(send(self.r, self.key, {"read": False}, path), 400, "INVALID")
        no_token = student_client(self.runner)
        no_token.defaults.clear()
        self.envelope(send(no_token, self.key, {}, path), 403, "CSRF")
        stamp = None
        for key in (self.key, self.key, uuid4()):
            self.assertTrue(self.envelope(send(self.r, key, {}, path))["read"])
            row.refresh_from_db()
            self.assertIsNotNone(row.read_at)
            stamp = stamp or row.read_at
            self.assertEqual(row.read_at, stamp)
        self.assertTrue(self.envelope(student_client(self.runner).get(INBOX))["items"][0]["read"])
        Notice.objects.update(recipient=self.other)
        self.envelope(send(self.r, self.key, {}, path), 404, "NOT_FOUND")

    def test_pages(self):
        for model, path, params, fields in (
            (Message, self.path, self.params, dict(sender=self.runner, assignment=self.assignment, body="Hi")),
            (Notice, INBOX, {}, dict(recipient=self.requester, kind="RUN_ENDED")),
        ):
            at = now()
            rows = model.objects.bulk_create([model(created_at=at, **fields) for _ in range(33)])
            first = self.envelope(self.a.get(path, params))
            self.assertEqual(len(first["items"]), 30)
            model.objects.create(**fields)
            second = self.envelope(self.a.get(path, params | {"before": first["next"]}))
            self.assertIsNone(second["next"])
            self.assertEqual([i["id"] for i in first["items"] + second["items"]],
                             sorted((str(r.pk) for r in rows), reverse=True))
            for bad in ("", "bad", first["next"]+"x", ["a", "b"]):
                self.envelope(self.a.get(path, params | {"before": bad}), 400, "INVALID")
            self.envelope(self.b.get(INBOX, {"before": first["next"]}), 400, "INVALID")


class WorkflowNotices(FoundationCase):
    def test_hold_rolls_back_on_notice_failure(self):
        run = self.make_run()
        client = student_client(self.requester)
        body = ask_body(self.gate, runId=str(run.pk))
        with patch.object(Notice.objects, "create", side_effect=OperationalError):
            self.envelope(send(client, uuid4(), body, ASK), 503, "UNAVAILABLE")
        self.assertFalse(Quest.objects.exists())
        self.assertFalse(Replay.objects.exists())

    def test_hold_accept_release_and_expiry(self):
        run = self.make_run()
        a, r = student_client(self.requester), student_client(self.runner)
        key = uuid4()
        for _ in range(2):
            self.envelope(send(a, key, ask_body(self.gate, runId=str(run.pk)), ASK), 201)
        quest = Quest.objects.get()
        self.envelope(send(r, uuid4(), accept_body(run, "HELD"), accept_url(quest)), 200)
        Run.objects.update(created_at=now() - timedelta(hours=1), expires_at=now())
        reconcile_due(runs=Run.objects.all())
        Quest.objects.update(created_at=now() - timedelta(hours=1), expires_at=now())
        reconcile_due(quests=Quest.objects.all())
        self.assertCountEqual(Notice.objects.values_list("recipient_id", "kind", "quest_id"), [
            (self.runner.pk, "HELD", quest.pk), (self.runner.pk, "RUN_ENDED", None),
            *((self.requester.pk, kind, quest.pk) for kind in ("ACCEPTED", "RELEASED", "EXPIRED")),
        ])


@override_settings(DEMO_MODE=True)
class ConcurrentSend(TransactionTestCase):
    # Reuse the core barrier at Replay insertion and its distinct PostgreSQL PID assertion.
    setUp = races.MutationRaces.setUp
    race = races.MutationRaces.race

    def test_identical_sends(self):
        path = f"{ASK}/{self.quest.pk}/messages"
        first, second = self.race([(self.key, self.message)] * 2, path)
        self.assertEqual([first.status_code, second.status_code], [201, 201])
        self.assertEqual(first.json()["data"], second.json()["data"])
        for model in (Message, Notice, Replay):
            self.assertEqual(model.objects.count(), 1)

"""Release and privacy regressions with disposable database records only."""

import json
import logging
from datetime import timedelta
from io import StringIO
from unittest.mock import patch
from uuid import uuid4

from django.contrib.auth.models import User
from django.db import connection
from django.test import override_settings
from django.utils.timezone import now

from comms.models import Notice
from core.apps import check_notice_storage
from core.models import Assignment, Event, Handover, LoginWindow, Quest, Replay, Run
from core.staff import ReasonForm
from .support import API, LOGIN, LOGOUT, SESSION, FoundationCase
from .test_mutations import send, student_client
from .test_workflows import ASK, PING, WorkflowCase, accept_body, accept_url, ask_body, ping_body


class RequestBoundaryTests(WorkflowCase):
    def test_invalid_choices_do_not_reflect_submitted_values(self):
        run, quest = self.make_run(), self.make_quest()
        for client, url, body in (
            (self.a, ASK, ask_body(self.gate, size=quest.parcel_ref)),
            (self.r, accept_url(quest), accept_body(run, status=quest.parcel_ref)),
            (self.r, f"{ASK}/{quest.pk}/report", {"reason": quest.parcel_ref}),
        ):
            response = send(client, uuid4(), body, url)
            self.envelope(response, 400, "INVALID")
            self.assertNotIn(quest.parcel_ref.encode(), response.content)
        self.assertFalse(Replay.objects.exists())
        self.assertFalse(LoginWindow.objects.exists())

    def test_ambiguous_and_missing_json_cannot_mutate_or_claim_a_key(self):
        valid = json.dumps(ask_body(self.gate))
        for body in (
            '{"authorized":false,' + valid[1:], '{"size":"MEDIUM",' + valid[1:],
            '{"nested":' + '[' * 1100 + '0' + ']' * 1100 + '}', '{"bad":NaN}',
        ):
            self.write(self.a, ASK, body, 400, "INVALID", self.key)
        with self.settings(DATA_UPLOAD_MAX_MEMORY_SIZE=len(valid) - 1):
            self.write(self.a, ASK, valid, 400, "INVALID", self.key)
        self.envelope(self.a.post(LOGOUT, b"", content_type="application/json"), 400, "INVALID")
        self.write(self.a, ASK + "?actor=other", valid, 400, "INVALID", self.key)
        self.envelope(self.a.get(PING + "/mine?format=json"), 400, "INVALID")
        self.assertFalse(Replay.objects.exists())
        self.assertFalse(LoginWindow.objects.exists())
        quest = self.write(self.a, ASK, valid, key=self.key)
        self.write(self.a, f"{ASK}/{quest['id']}/cancel", b"", 400, "INVALID")
        self.assertEqual(Quest.objects.get().status, "PENDING")

    @override_settings(ALLOWED_HOSTS=["localhost", "127.0.0.1"], CSRF_TRUSTED_ORIGINS=[])
    def test_development_proxy_needs_browser_host_or_explicit_origin(self):
        browser = {"HTTP_HOST": "localhost:5173", "HTTP_ORIGIN": "http://localhost:5173"}
        token = self.envelope(self.client.get(SESSION, **browser))["csrfToken"]
        rewritten = browser | {"HTTP_HOST": "127.0.0.1:8000"}
        self.envelope(self.post(LOGIN, self.credentials(), token, **rewritten), 403, "CSRF")
        authenticated = self.envelope(self.post(LOGIN, self.credentials(), token, **browser))
        self.envelope(self.post(LOGOUT, {}, token, **browser), 403, "CSRF")
        with self.settings(CSRF_TRUSTED_ORIGINS=[browser["HTTP_ORIGIN"]]):
            self.envelope(self.post(LOGOUT, {}, authenticated["csrfToken"], **rewritten))
        self.envelope(self.client.get(PING + "/mine", **browser), 401, "LOGIN_REQUIRED")

    @override_settings(
        DEBUG=False, SESSION_COOKIE_SECURE=True, CSRF_COOKIE_SECURE=True,
        SECURE_SSL_REDIRECT=True, SECURE_PROXY_SSL_HEADER=("HTTP_X_FORWARDED_PROTO", "https"),
    )
    def test_https_proxy_login_and_logout_issue_only_secure_cookies(self):
        edge = {
            "HTTP_HOST": "testserver", "HTTP_X_FORWARDED_PROTO": "https",
            "HTTP_ORIGIN": "https://testserver",
        }
        token = self.envelope(self.client.get(SESSION, **edge))["csrfToken"]
        login = self.post(LOGIN, self.credentials(), token, **edge)
        session = self.envelope(login)
        for name in ("sessionid", "csrftoken"):
            self.assertTrue(login.cookies[name]["secure"])
            self.assertEqual(login.cookies[name]["samesite"], "Lax")
        self.assertTrue(login.cookies["sessionid"]["httponly"])
        self.envelope(self.post(LOGOUT, {}, session["csrfToken"], **edge))
        self.envelope(self.client.get(PING + "/mine", **edge), 401, "LOGIN_REQUIRED")

    def test_log_handlers_exclude_request_values_and_exception_details(self):
        marker = "private-synthetic-marker"
        output = StringIO()
        for name in ("django.request", "django.server", "django.security", "django.db.backends"):
            logger = logging.getLogger(name)
            self.assertFalse(logger.propagate)
            self.assertTrue(logger.handlers)
            for handler in logger.handlers:
                self.enterContext(patch.object(handler, "stream", output))
        self.envelope(self.a.get(API + marker + "?label=" + marker), 404, "NOT_FOUND")
        try:
            raise ValueError(marker)
        except ValueError:
            for name in ("django.server", "django.db.backends", "django.security.DisallowedHost"):
                logging.getLogger(name).exception("private diagnostic %s", marker)
        self.assertIn("status=404", output.getvalue())
        self.assertIn("exception=ValueError", output.getvalue())
        self.assertNotIn(marker, output.getvalue())

    def test_hidden_admin_fields_cannot_be_used_as_filters_or_notes(self):
        self.assertFalse(ReasonForm({"reason": "Checked PKG-DEMO1"}).is_valid())
        self.client.force_login(User.objects.create_user("operator", is_staff=True, is_superuser=True))
        for model, lookup in (
            ("profile", "user_id"), ("run", "runner_id"), ("quest", "requester_id"),
            ("report", "resolved_by_id"), ("assignment", "quest__parcel_ref"),
        ):
            response = self.client.get(f"/admin/core/{model}/?{lookup}=1")
            self.assertEqual(response.status_code, 400)

    def test_dispute_blocks_collection_but_does_not_extend_run_intake(self):
        run = self.make_run()
        quest = self.make_quest(run=run, status="ACCEPTED")
        assignment = Assignment.objects.create(quest=quest, run=run)
        path = f"{ASK}/{quest.pk}"
        self.write(self.a, path + "/report", {"reason": "UNSAFE"})
        self.notify.reset_mock()
        with patch("core.custody.timezone.now", return_value=run.expires_at):
            self.write(self.r, path + "/collect",
                       {"assignmentId": str(assignment.pk), "authorized": True}, 409, "ON_HOLD")
        self.assertEqual(Run.objects.get().status, "EXPIRED")
        self.assertTrue(Quest.objects.filter(status="ACCEPTED", on_hold=True, run=run).exists())
        self.assertTrue(Assignment.objects.filter(released_at=None, collected_at=None).exists())
        self.assertFalse(Replay.objects.filter(scope="collect").exists())
        self.notify.assert_called_once_with(recipient_id=self.runner.pk, kind="RUN_ENDED", quest_id=None)

    def test_early_code_request_reconciles_overdue_assignment_without_issuing(self):
        run = self.make_run()
        quest = self.make_quest(run=run, status="ACCEPTED")
        Assignment.objects.create(quest=quest, run=run)
        with patch("core.custody.timezone.now", return_value=run.expires_at):
            self.write(self.a, f"{ASK}/{quest.pk}/code", {}, 409, "INVALID_STATE")
        self.assertEqual(Run.objects.get().status, "EXPIRED")
        self.assertTrue(Quest.objects.filter(run=None, status="PENDING").exists())
        self.assertEqual(Assignment.objects.get().released_at, run.expires_at)
        self.assertFalse(Handover.objects.exists())
        self.assertFalse(Replay.objects.exists())
        self.assertEqual(self.notify.call_count, 2)


class CommsBoundaryTests(FoundationCase):
    pending = "Notice storage is pending the comms migration."

    def setUp(self):
        super().setUp()
        self.run = self.make_run()
        self.a = student_client(self.requester)
        self.body = ask_body(self.gate, runId=str(self.run.pk))

    def use_placeholder(self):
        # Simulate the old comms app only where core looks it up. Leave the
        # process-wide Django registry and the real deployment check intact.
        registry = self.enterContext(patch("core.apps.apps"))
        registry.get_app_config.return_value.models = {}
        self.enterContext(patch("core.transitions.apps", registry))
        return self.enterContext(patch("comms.services.notify", side_effect=NotImplementedError(self.pending)))

    @override_settings(DEBUG=False)
    def test_hosted_demo_blocked_and_pending_notice_rolls_back(self):
        notify = self.use_placeholder()
        self.assertEqual([issue.id for issue in check_notice_storage(None)], ["core.E001"])
        with self.settings(DEMO_MODE=False):
            self.assertEqual(check_notice_storage(None), [])
        response = send(self.a, uuid4(), self.body, ASK)
        notify.assert_called_once()
        self.envelope(response, 503, "UNAVAILABLE")
        self.assertNotIn(b"Notice", response.content)
        for model in (Quest, Replay, Event, LoginWindow, Notice):
            self.assertFalse(model.objects.exists())

    @override_settings(DEBUG=True)
    def test_development_placeholder_is_explicit_and_retries_do_not_repeat_it(self):
        notify = self.use_placeholder()
        key = uuid4()
        with self.assertLogs("core.transitions", level="WARNING") as messages:
            for _ in range(2):
                self.envelope(send(self.a, key, self.body, ASK), 201)
        notify.assert_called_once_with(recipient_id=self.runner.pk, kind="HELD", quest_id=Quest.objects.get().pk)
        self.assertFalse(Notice.objects.exists())
        self.assertEqual(Event.objects.get().reason, "NOTICE_PENDING")
        self.assertEqual(len(messages.output), 1)
        self.assertNotIn(self.body["parcelRef"], messages.output[0])

    @override_settings(DEBUG=True)
    def test_unrecognized_storage_failure_is_never_treated_as_the_placeholder(self):
        self.use_placeholder().side_effect = NotImplementedError("unexpected")
        self.envelope(send(self.a, uuid4(), self.body, ASK), 503, "UNAVAILABLE")
        self.assertFalse(Quest.objects.exists())

    @override_settings(DEBUG=True)
    def test_registered_storage_never_falls_back_even_for_the_old_sentinel(self):
        with patch("comms.services.notify", side_effect=NotImplementedError(self.pending)):
            self.envelope(send(self.a, uuid4(), self.body, ASK), 503, "UNAVAILABLE")
        self.assertFalse(Quest.objects.exists())

    def assert_real_notice_once(self):
        key = uuid4()
        with self.assertNoLogs("core.transitions", level="WARNING"):
            first = self.envelope(send(self.a, key, self.body, ASK), 201)
            self.assertEqual(self.envelope(send(self.a, key, self.body, ASK), 201), first)
        notice = Notice.objects.get()
        self.assertEqual((notice.recipient_id, notice.kind, str(notice.quest_id)),
                         (self.runner.pk, "HELD", first["id"]))
        self.assertIsNone(notice.read_at)
        self.assertEqual(Event.objects.get().reason, "")
        self.assertEqual(Replay.objects.get().resource_id, notice.quest_id)

    @override_settings(DEBUG=True)
    def test_development_uses_installed_storage_without_placeholder(self):
        self.assert_real_notice_once()

    @override_settings(DEBUG=False)
    def test_hosted_notice_is_registered_and_persists_once_without_placeholder(self):
        self.assertEqual(check_notice_storage(None), [])
        self.assert_real_notice_once()

    @override_settings(DEBUG=False)
    def test_registered_model_with_missing_table_cannot_commit_a_reservation(self):
        # Point the ORM at an absent relation without modifying the test schema.
        # Inspect the HTTP result instead of re-raising the server's database error.
        missing = "comms_notice_not_migrated"
        self.assertNotIn(missing, connection.introspection.table_names())
        key = uuid4()
        with (
            patch.object(Notice._meta, "db_table", missing),
            patch.object(self.a, "raise_request_exception", False),
        ):
            self.assertEqual(check_notice_storage(None), [])  # Registration is independent of DDL.
            response = send(self.a, key, self.body, ASK)
        self.envelope(response, 503, "UNAVAILABLE")
        self.assertNotIn(missing.encode(), response.content)
        for model in (Quest, Replay, Event, LoginWindow, Notice):
            self.assertFalse(model.objects.exists())
        self.envelope(send(self.a, key, self.body, ASK), 201)
        self.assertEqual(Notice.objects.get().quest_id, Quest.objects.get().pk)


class QueryBudgetTests(WorkflowCase):
    def measure(self, budget, call, *args, status=200, public_list=False):
        # Count SELECTs independently of the extra savepoints introduced by TestCase.
        # Never retain SQL, session keys or bind values.
        statements = []

        def capture(execute, sql, params, many, context):
            if sql.startswith("SELECT"):
                statements.append(('"password"' in sql, '"parcel_ref"' in sql))
            return execute(sql, params, many, context)

        with connection.execute_wrapper(capture):
            result = self.envelope(call(*args), status)
        self.assertLessEqual(len(statements), budget)
        if public_list:
            # One Django session user lookup. No hashes for the listed participants.
            self.assertEqual(sum(auth for auth, _ in statements), 1)
            self.assertFalse(any(label for _, label in statements))
        return result

    def test_pickup_and_report_query_budgets(self):
        self.measure(11, send, self.r, uuid4(), ping_body(self.gate), PING, status=201)
        run, quest = Run.objects.get(), self.make_quest()
        self.measure(6, self.a.get, f"{PING}?locationId={self.gate.pk}", public_list=True)
        self.measure(7, self.r.get, f"{PING}/{run.pk}/candidates", public_list=True)
        self.measure(19, send, self.r, uuid4(), accept_body(run), accept_url(quest))
        self.measure(5, self.r.get, f"{ASK}/{quest.pk}")
        args = (send, self.r, uuid4(), {"reason": "UNSAFE"}, f"{ASK}/{quest.pk}/report")
        self.measure(16, *args, status=201)
        self.measure(15, *args, status=201)

    def test_hundred_item_history_is_bounded_newest_first_without_per_row_queries(self):
        at = now()
        runs, quests, assignments = [], [], []
        for i in range(101):
            created = at - timedelta(hours=i + 1)
            run = Run(runner=self.runner, location=self.gate, capacity=1, created_at=created,
                      status="CLOSED", ended_at=created + timedelta(minutes=4),
                      expires_at=created + timedelta(minutes=5))
            quest = Quest(requester=self.requester, location=self.gate, run=run, status="COMPLETED",
                          prepaid=True, authorized=True, size="SMALL", parcel_ref=f"PKG-TEST{i}",
                          created_at=created, expires_at=created + timedelta(minutes=30))
            runs.append(run)
            quests.append(quest)
            assignments.append(Assignment(
                quest=quest, run=run, accepted_at=created, collected_at=created + timedelta(minutes=1),
                completed_at=created + timedelta(minutes=4),
            ))
        Run.objects.bulk_create(runs)
        Quest.objects.bulk_create(quests)
        Assignment.objects.bulk_create(assignments)
        for client, path, rows, budget in (
            (self.a, ASK + "/mine?as=requester", quests, 5),
            (self.r, ASK + "/mine?as=runner", quests, 5),
            (self.r, PING + "/mine", runs, 6),
        ):
            items = self.measure(budget, client.get, path, public_list=True)
            self.assertEqual([item["id"] for item in items], [str(row.pk) for row in rows[:100]])

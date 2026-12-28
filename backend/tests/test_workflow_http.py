"""Real loopback requests with separate cookies, CSRF rotation and disposable data."""

import secrets
from unittest.mock import patch
from uuid import uuid4

from django.contrib.auth.models import User
from django.test import LiveServerTestCase, override_settings

from core.models import Assignment, Event, Location, Profile, Quest
from . import smoke_http
from .test_workflows import ask_body, ping_body


@override_settings(DEMO_MODE=True)
class WorkflowHTTP(LiveServerTestCase):
    host = "127.0.0.1"

    def login(self, name):
        password = secrets.token_urlsafe(24)
        user = User.objects.create_user(name, password=password)
        profile = Profile.objects.create(user=user, alias="Synthetic", is_demo=True)
        browser = smoke_http.Browser()
        self.assertIsNone(browser.api("auth/session")["user"])
        session = browser.api("auth/login", {"username": name, "password": password})
        self.assertEqual(session["user"]["id"], str(profile.pk))
        self.assertEqual(browser.api("auth/session")["user"], session["user"])
        return browser

    def test_open_and_reserved_pickups(self):
        self.enterContext(patch.object(smoke_http, "BASE", self.live_server_url + "/api/v1/"))
        gate = Location.objects.create(name="Test Gate")
        a, b, runner = [self.login(name) for name in ("requester_1", "requester_2", "runner_1")]
        self.assertEqual(a.api("locations")[0]["id"], str(gate.pk))
        pending = a.api("quests", ask_body(gate), 201, key=uuid4())
        self.assertEqual(pending["status"], "PENDING")
        run = runner.api("runs", ping_body(gate), 201, key=uuid4())
        run_id = run["id"]
        discover = f"runs?locationId={gate.pk}"
        self.assertEqual(b.api(discover), [run])
        candidates = f"runs/{run_id}/candidates"
        self.assertEqual(a.api(candidates, expected=404), "NOT_FOUND")
        self.assertEqual(runner.api(candidates), [pending])
        self.assertNotIn("parcelRef", pending)
        held = b.api("quests", ask_body(gate, runId=run_id, parcelRef="PKG-HELD1"), 201, key=uuid4())
        self.assertEqual(held["status"], "HELD")
        self.assertEqual(runner.api(candidates), [held, pending])
        self.assertEqual(a.api("locations")[0]["openSlots"], 1)

        for requester, outsider, quest in ((a, b, pending), (b, a, held)):
            path = f"quests/{quest['id']}"
            self.assertEqual(runner.api(path, expected=404), "NOT_FOUND")
            key = uuid4()
            body = {"runId": run_id, "expectedStatus": quest["status"]}
            accepted = runner.api(path + "/accept", body, key=key)
            self.assertEqual(accepted["status"], "ACCEPTED")
            self.assertTrue(accepted["assignmentId"])
            self.assertEqual(runner.api(path + "/accept", body, key=key), accepted)
            self.assertEqual(outsider.api(path, expected=404), "NOT_FOUND")
            self.assertEqual(requester.api("quests/mine?as=requester"), [accepted])
            detail = requester.api(path)
            self.assertTrue(detail["canChat"])
            self.assertEqual(detail, runner.api(path))
            self.assertEqual(a.api("locations")[0]["openSlots"], 0)
        self.assertEqual(a.api(discover), [])
        self.assertEqual(runner.api(candidates), [])
        self.assertEqual(runner.api("runs/mine")[0]["available"], 0)
        self.assertEqual(len(runner.api("quests/mine?as=runner")), 2)
        self.assertEqual(Quest.objects.filter(status="ACCEPTED").count(), 2)
        self.assertEqual(Assignment.objects.count(), 2)
        self.assertEqual(Event.objects.count(), 5)
        for browser in (a, b, runner):
            self.assertIsNone(browser.api("auth/logout", {})["user"])
            self.assertEqual(browser.api("runs/mine", expected=401), "LOGIN_REQUIRED")

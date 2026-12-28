"""Exercise the real API with separate cookie jars and disposable students."""

import secrets
from unittest.mock import patch
from uuid import uuid4

from django.contrib.auth.models import User
from django.test import LiveServerTestCase, override_settings

from core.models import Location, Profile
from tests import smoke_http
from tests.test_workflows import ask_body, ping_body


@override_settings(DEMO_MODE=True)
class CommunicationsHTTP(LiveServerTestCase):
    host = "127.0.0.1"

    def login(self, name):
        password = secrets.token_urlsafe(24)
        user = User.objects.create_user(name, password=password)
        profile = Profile.objects.create(user=user, alias="Synthetic", is_demo=True)
        browser = smoke_http.Browser()
        self.assertIsNone(browser.api("auth/session")["user"])
        credentials = {"username": name, "password": password}
        session = browser.api("auth/login", credentials)
        self.assertEqual(session["user"]["id"], str(profile.pk))
        return browser, credentials

    def test_accepted_thread_and_private_inbox(self):
        self.enterContext(patch.object(smoke_http, "BASE", self.live_server_url + "/api/v1/"))
        gate = Location.objects.create(name="Test Gate")
        requester, _ = self.login("requester_1")
        runner, credentials = self.login("runner_1")
        stranger, _ = self.login("requester_2")

        run = runner.api("runs", ping_body(gate), 201, key=uuid4())
        quest = requester.api("quests", ask_body(gate, runId=run["id"]), 201, key=uuid4())
        self.assertEqual(quest["status"], "HELD")
        path = f"quests/{quest['id']}"
        accept = {"runId": run["id"], "expectedStatus": "HELD"}
        accepted = runner.api(path + "/accept", accept, key=uuid4())
        self.assertEqual(accepted["status"], "ACCEPTED")
        assignment = accepted["assignmentId"]
        thread = path + "/messages"
        page = f"{thread}?assignmentId={assignment}"
        body = {"assignmentId": assignment, "body": "Near the gate"}
        key = uuid4()
        message = requester.api(thread, body, 201, key=key)
        self.assertEqual(message["sender"], requester.api("auth/session")["user"])
        self.assertEqual(message["assignmentId"], assignment)
        self.assertEqual(message["body"], body["body"])
        self.assertEqual(requester.api(thread, body, 201, key=key), message)
        changed = body | {"body": "On my way"}
        self.assertEqual(requester.api(thread, changed, 409, key=key), "KEY_REUSED")
        self.assertEqual(stranger.api(page, expected=404), "NOT_FOUND")
        self.assertEqual(stranger.api(thread, body, 404, key=uuid4()), "NOT_FOUND")
        self.assertEqual(runner.api(page), {"items": [message], "next": None})

        self.assertEqual(stranger.api("notifications")["items"], [])
        accepted_notice, = requester.api("notifications")["items"]
        self.assertEqual(accepted_notice["kind"], "ACCEPTED")
        notice, held = runner.api("notifications")["items"]
        self.assertEqual(held["kind"], "HELD")
        self.assertEqual(set(notice), {"id", "questId", "createdAt", "kind", "read"})
        self.assertEqual(notice["questId"], quest["id"])
        self.assertEqual(notice["kind"], "MESSAGE")
        self.assertFalse(notice["read"])
        read = f"notifications/{notice['id']}/read"
        for outsider in (requester, stranger):
            self.assertEqual(outsider.api(read, {}, 404, key=uuid4()), "NOT_FOUND")
        read_key = uuid4()
        for _ in range(2):
            self.assertEqual(runner.api(read, {}, key=read_key), notice | {"read": True})

        self.assertIsNone(runner.api("auth/logout", {})["user"])
        for resource in (page, "notifications"):
            self.assertEqual(runner.api(resource, expected=401), "LOGIN_REQUIRED")
        self.assertEqual(runner.api(read, {}, 401, key=read_key), "LOGIN_REQUIRED")
        self.assertEqual(requester.api(page)["items"], [message])
        self.assertEqual(stranger.api(page, expected=404), "NOT_FOUND")
        runner.api("auth/login", credentials)
        self.assertEqual(runner.api("notifications")["items"], [notice | {"read": True}, held])

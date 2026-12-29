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

    def start_chat(self):
        self.enterContext(patch.object(smoke_http, "BASE", self.live_server_url + "/api/v1/"))
        self.gate = Location.objects.create(name="Lifecycle Gate")
        self.a, _ = self.login("requester_1")
        self.r, _ = self.login("runner_1")
        self.run = self.r.api("runs", ping_body(self.gate), 201, key=uuid4())
        quest = self.a.api("quests", ask_body(self.gate), 201, key=uuid4())
        self.path = f"quests/{quest['id']}"
        accept = {"runId": self.run["id"], "expectedStatus": "PENDING"}
        accepted = self.r.api(self.path + "/accept", accept, key=uuid4())
        self.link = {"assignmentId": accepted["assignmentId"]}
        self.thread = self.path + "/messages"
        self.page = self.thread + "?assignmentId=" + accepted["assignmentId"]
        self.key = uuid4()
        self.body = self.link | {"body": "At the desk"}
        self.a.api(self.thread, self.body, 201, key=self.key)

    def revoked(self):
        for browser in (self.a, self.r):
            self.assertEqual(browser.api(self.page, expected=404), "NOT_FOUND")
            self.assertEqual(browser.api(self.thread, self.body, 404, key=uuid4()), "NOT_FOUND")
        self.assertEqual(self.a.api(self.thread, self.body, 404, key=self.key), "NOT_FOUND")

    def kinds(self, browser):
        return [row["kind"] for row in browser.api("notifications")["items"]]

    def test_completion(self):
        self.start_chat()
        self.r.api(self.path + "/collect", self.link | {"authorized": True}, key=uuid4())
        self.assertEqual(self.kinds(self.a), ["COLLECTED", "ACCEPTED"])
        self.assertEqual(len(self.r.api(self.page)["items"]), 1)
        self.r.api(self.thread, self.link | {"body": "Ready"}, 201, key=uuid4())
        issued = self.a.api(self.path + "/code", {}, key=uuid4())
        key = uuid4()
        for _ in range(2):
            result = self.r.api(self.path + "/verify", self.link | {"code": issued["code"]}, key=key)
            self.assertEqual(result["status"], "COMPLETED")
        self.revoked()
        self.assertEqual(self.kinds(self.a), ["COMPLETED", "MESSAGE", "COLLECTED", "ACCEPTED"])
        self.assertEqual(self.kinds(self.r), ["COMPLETED", "MESSAGE"])

    def test_dispute(self):
        self.start_chat()
        key = uuid4()
        for _ in range(2):
            self.a.api(self.path + "/report", {"reason": "UNRESPONSIVE"}, 201, key=key)
        self.revoked()
        self.assertEqual(self.kinds(self.r), ["REPORTED", "MESSAGE"])
        self.assertEqual(self.kinds(self.a), ["ACCEPTED"])

    def test_abort_reassignment_and_cancellation(self):
        self.start_chat()
        key = uuid4()
        for _ in range(2):
            self.r.api(f"runs/{self.run['id']}/abort", {}, key=key)
        self.assertEqual(self.kinds(self.a), ["RELEASED", "ACCEPTED"])
        self.revoked()
        replacement, _ = self.login("runner_2")
        run = replacement.api("runs", ping_body(self.gate), 201, key=uuid4())
        accept = {"runId": run["id"], "expectedStatus": "PENDING"}
        new = replacement.api(self.path + "/accept", accept, key=uuid4())
        self.revoked()
        page = self.thread + "?assignmentId=" + new["assignmentId"]
        self.assertEqual(replacement.api(self.page, expected=404), "NOT_FOUND")
        self.assertEqual(replacement.api(page)["items"], [])
        key = uuid4()
        for _ in range(2):
            self.a.api(self.path + "/cancel", {}, key=key)
        self.assertEqual(self.kinds(replacement), ["CANCELLED"])
        self.assertEqual(replacement.api(page, expected=404), "NOT_FOUND")

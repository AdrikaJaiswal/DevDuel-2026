from pathlib import Path
from tempfile import TemporaryDirectory
from uuid import uuid4

from django.test import SimpleTestCase, override_settings
from django.urls import Resolver404, resolve


@override_settings(SECURE_SSL_REDIRECT=False)
class FrontendRoutingTests(SimpleTestCase):
    def setUp(self):
        bundle = TemporaryDirectory()
        self.addCleanup(bundle.cleanup)
        self.directory = Path(bundle.name)
        self.enterContext(override_settings(FRONTEND_DIR=self.directory))

    def test_shell_on_refresh_and_deep_links(self):
        (self.directory / "index.html").write_bytes(b"<main>Test shell</main>")
        for path in (
            "/", "/ask", "/newRun", "/runs", "/notices", "/quests/pending",
            "/quests/active", "/quests/history", f"/quest/{uuid4()}", f"/run/{uuid4()}",
        ):
            with self.subTest(path=path):
                response = self.client.get(path)
                self.assertEqual(response.status_code, 200)
                self.assertIn("no-store", response["Cache-Control"])
                self.assertEqual(b"".join(response.streaming_content), b"<main>Test shell</main>")

    def test_only_safe_methods_and_built_shell(self):
        self.assertEqual(self.client.get("/").status_code, 404)
        self.assertEqual(self.client.post("/ask").status_code, 405)
        (self.directory / "index.html").write_bytes(b"<main>Test shell</main>")
        self.assertEqual(self.client.head("/ask").status_code, 200)

    def test_no_fallback_for_api_admin_static_or_unknown_routes(self):
        for path in (
            "/api", "/api/v1/health", "/api/v1/missing", "/api/schema/", "/admin",
            "/admin/", "/admin/missing", "/static/pingo/assets/missing.js", "/unknown",
            "/.env", "/quest/invalid", "/quests/other",
        ):
            with self.subTest(path=path):
                try:
                    match = resolve(path)
                except Resolver404:
                    continue
                self.assertNotEqual(match.url_name, "frontend")

from pathlib import Path

import environ
from django.core.exceptions import ImproperlyConfigured

BASE_DIR = Path(__file__).resolve().parent.parent
env = environ.Env()
env.read_env(BASE_DIR / ".env", overwrite=False)

DEBUG = env.bool("DEBUG", default=False)
SECRET_KEY = env("SECRET_KEY")
HANDOVER_SECRET = env("HANDOVER_SECRET")
if not SECRET_KEY or not HANDOVER_SECRET or SECRET_KEY == HANDOVER_SECRET:
    raise ImproperlyConfigured("Set distinct non-empty SECRET_KEY and HANDOVER_SECRET.")
if not DEBUG and min(len(SECRET_KEY), len(HANDOVER_SECRET)) < 50:
    raise ImproperlyConfigured("Use independently generated secrets of at least 50 characters.")

ALLOWED_HOSTS = env.list("ALLOWED_HOSTS")
CSRF_TRUSTED_ORIGINS = env.list("CSRF_TRUSTED_ORIGINS", default=[])
if not ALLOWED_HOSTS or any(not host or "*" in host for host in ALLOWED_HOSTS):
    raise ImproperlyConfigured("List explicit ALLOWED_HOSTS.")
if any(
    "*" in origin or (not DEBUG and not origin.startswith("https://"))
    for origin in CSRF_TRUSTED_ORIGINS
):
    raise ImproperlyConfigured("Use explicit trusted origins and HTTPS in production.")

DEMO_MODE = env.bool("DEMO_MODE", default=False)
# Keep passwords out of the public account metadata. Only seed_demo reads them.
DEMO_STUDENTS = {
    "requester_1": "Amber Kite",
    "requester_2": "Blue Finch",
    "runner_1": "Silver Fox",
    "runner_2": "Green Comet",
}

database = env.db("DATABASE_URL")
if database.get("ENGINE") != "django.db.backends.postgresql" or not database.get("NAME"):
    raise ImproperlyConfigured("DATABASE_URL must name a PostgreSQL database.")
database.setdefault("OPTIONS", {}).setdefault("connect_timeout", 5)
DATABASES = {"default": database}

INSTALLED_APPS = [
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
    "rest_framework",
    "drf_spectacular",
    "drf_spectacular_sidecar",
    "core",
    "comms",
]
MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "core.middleware.ApiResponseMiddleware",
    *([] if DEBUG else ["whitenoise.middleware.WhiteNoiseMiddleware"]),
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]
ROOT_URLCONF = "config.urls"
WSGI_APPLICATION = "config.wsgi.application"
TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
            ],
        },
    },
]
AUTH_PASSWORD_VALIDATORS = [
    {"NAME": f"django.contrib.auth.password_validation.{name}"}
    for name in (
        "UserAttributeSimilarityValidator",
        "MinimumLengthValidator",
        "CommonPasswordValidator",
        "NumericPasswordValidator",
    )
]
TIME_ZONE = "UTC"
USE_TZ = True
DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"
STATIC_URL = "/static/"
STATIC_ROOT = BASE_DIR / "staticfiles"
# Fresh development and CI checkouts use Django's static file finders.
# Only production builds run collectstatic and have a hashed manifest.
if not DEBUG:
    STORAGES = {
        "default": {"BACKEND": "django.core.files.storage.FileSystemStorage"},
        "staticfiles": {"BACKEND": "whitenoise.storage.CompressedManifestStaticFilesStorage"},
    }

SESSION_COOKIE_HTTPONLY = True
SESSION_COOKIE_SAMESITE = CSRF_COOKIE_SAMESITE = "Lax"
SESSION_COOKIE_SECURE = CSRF_COOKIE_SECURE = not DEBUG
SECURE_SSL_REDIRECT = not DEBUG
SECURE_HSTS_PRELOAD = not DEBUG and env.bool("HSTS_PRELOAD", default=False)
SECURE_HSTS_SECONDS = 0 if DEBUG else (31536000 if SECURE_HSTS_PRELOAD else 3600)
SECURE_HSTS_INCLUDE_SUBDOMAINS = not DEBUG
if env.bool("TRUST_PROXY_HTTPS", default=False):
    SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")
    # Render accepts redirects as healthy. A direct probe must actually query Postgres.
    SECURE_REDIRECT_EXEMPT = [r"^api/v1/health$"]

REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": ["core.authentication.StudentSessionAuthentication"],
    "DEFAULT_PERMISSION_CLASSES": ["rest_framework.permissions.IsAuthenticated"],
    "DEFAULT_PARSER_CLASSES": ["rest_framework.parsers.JSONParser"],
    "DEFAULT_RENDERER_CLASSES": ["rest_framework.renderers.JSONRenderer"],
    "EXCEPTION_HANDLER": "core.api.exception_handler",
    "DEFAULT_SCHEMA_CLASS": "drf_spectacular.openapi.AutoSchema",
}
SPECTACULAR_SETTINGS = {
    "TITLE": "Pingo API",
    "VERSION": "1.0",
    "DESCRIPTION": (
        "Use same-origin cookies. GET /api/v1/auth/session first. Send its csrfToken "
        "in X-CSRFToken on every POST, including login. Replace it after login and "
        "logout. Swagger reads the current CSRF cookie automatically. "
        "Student sessions only. All timestamps are UTC."
    ),
    "SERVE_INCLUDE_SCHEMA": False,
    "SWAGGER_UI_DIST": "SIDECAR",
    "SWAGGER_UI_FAVICON_HREF": "SIDECAR",
    # The default Swagger interceptor embeds a token at page load, stale after login.
    "SWAGGER_UI_SETTINGS": """
    {
      validatorUrl: null,
      requestInterceptor: request => {
        if (request.method === "POST" && new URL(request.url, location.href).origin === location.origin) {
          const token = document.cookie.split("; ").find(c => c.startsWith("csrftoken="));
          if (token) request.headers["X-CSRFToken"] = token.slice("csrftoken=".length);
        }
        return request;
      }
    }
    """,
}

"""
Base settings shared by every environment.

Every secret comes from environment variables (see backend/.env.example; locally they live in the
repo-root .env). Nothing sensitive is
hard-coded here, so this file is safe to keep in a public repository.
"""

from datetime import timedelta
from pathlib import Path

import environ

BASE_DIR = Path(__file__).resolve().parents[2]

env = environ.Env()
# Local development convenience only: the repo-root .env (gitignored) is the single local secrets file.
# Production injects variables via docker compose env_file and has no .env in the image.
if (BASE_DIR.parent / ".env").is_file():
    env.read_env(BASE_DIR.parent / ".env")

SECRET_KEY = env("DJANGO_SECRET_KEY")
DEBUG = env.bool("DJANGO_DEBUG", default=False)
ALLOWED_HOSTS = env.list("DJANGO_ALLOWED_HOSTS", default=[])

# Random, non-guessable path for the Django admin in production (e.g. "ops-7f3k9q/").
ADMIN_URL = env("DJANGO_ADMIN_URL", default="admin/")

# Background work (django.tasks): Moodle calls and the periodic jobs (apps/core/schedule.py).
# TASKS_QUEUE=database (set by docker-compose for backend + worker): queued in Postgres, run by the worker
# container (python manage.py db_worker), no broker. Otherwise tasks run inline after commit, as before.
TASKS_QUEUE = env("TASKS_QUEUE", default="immediate")
TASKS = {
    "default": {
        "BACKEND": "django_tasks_db.DatabaseBackend"
        if TASKS_QUEUE == "database"
        else "django.tasks.backends.immediate.ImmediateBackend",
        "QUEUES": ["default"],
    }
}

INSTALLED_APPS = [
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
    # Third party
    "corsheaders",
    "rest_framework",
    "django_filters",
    "axes",
    "storages",
    "django_tasks_db",
    # Local
    "apps.core",
    "apps.accounts",
    "apps.catalog",
    "apps.cms",
    "apps.crm",
    "apps.payments",
    "apps.notifications",
    "apps.corporate",
    "apps.lms",
    "apps.sso",
    "apps.marketing",
]

MIDDLEWARE = [
    "apps.core.middleware.ProxyRealIPMiddleware",
    "django.middleware.security.SecurityMiddleware",
    "apps.core.middleware.SecurityHeadersMiddleware",
    "whitenoise.middleware.WhiteNoiseMiddleware",
    "corsheaders.middleware.CorsMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
    # Must be last: locks out brute-force login attempts.
    "axes.middleware.AxesMiddleware",
]

ROOT_URLCONF = "config.urls"
WSGI_APPLICATION = "config.wsgi.application"

TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [],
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

# ---------------------------------------------------------------------------
# Database & cache
# ---------------------------------------------------------------------------
DATABASES = {"default": env.db("DATABASE_URL")}
DATABASES["default"]["CONN_MAX_AGE"] = env.int("DB_CONN_MAX_AGE", default=60)
DATABASES["default"]["CONN_HEALTH_CHECKS"] = True
DATABASES["default"]["ATOMIC_REQUESTS"] = True

# Database-backed cache keeps throttling consistent across gunicorn workers without adding Redis.
CACHES = {
    "default": {
        "BACKEND": "django.core.cache.backends.db.DatabaseCache",
        "LOCATION": "django_cache",
    }
}

DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

# ---------------------------------------------------------------------------
# Authentication
# ---------------------------------------------------------------------------
AUTH_USER_MODEL = "accounts.User"

AUTHENTICATION_BACKENDS = [
    "axes.backends.AxesStandaloneBackend",
    "django.contrib.auth.backends.ModelBackend",
]

PASSWORD_HASHERS = [
    "django.contrib.auth.hashers.Argon2PasswordHasher",
    "django.contrib.auth.hashers.PBKDF2PasswordHasher",
]

AUTH_PASSWORD_VALIDATORS = [
    {"NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator"},
    {"NAME": "django.contrib.auth.password_validation.MinimumLengthValidator", "OPTIONS": {"min_length": 12}},
    {"NAME": "django.contrib.auth.password_validation.CommonPasswordValidator"},
    {"NAME": "django.contrib.auth.password_validation.NumericPasswordValidator"},
]

# Staff password-reset links (emailed from /app) expire after an hour and die once the password changes.
PASSWORD_RESET_TIMEOUT = 60 * 60

# Brute-force protection: lock a username+IP pair after 5 failures for 1 hour.
AXES_FAILURE_LIMIT = env.int("AXES_FAILURE_LIMIT", default=5)
AXES_COOLOFF_TIME = timedelta(hours=1)
AXES_LOCKOUT_PARAMETERS = [["username", "ip_address"]]
AXES_RESET_ON_SUCCESS = True
AXES_USERNAME_CALLABLE = "apps.accounts.axes.get_username"
AXES_LOCKOUT_CALLABLE = "apps.accounts.axes.lockout_response"

# Staff sessions: short-lived, HttpOnly, never readable from JavaScript.
SESSION_COOKIE_AGE = env.int("SESSION_COOKIE_AGE", default=60 * 60 * 8)
# Slide session expiration on active requests so staff aren't logged out mid-day
SESSION_SAVE_EVERY_REQUEST = True
SESSION_COOKIE_HTTPONLY = True
SESSION_COOKIE_SAMESITE = "Lax"
SESSION_COOKIE_NAME = "twings_sid"
CSRF_COOKIE_HTTPONLY = True  # the SPA reads the token from /auth/csrf/, not from the cookie
CSRF_COOKIE_SAMESITE = "Lax"
CSRF_COOKIE_NAME = "twings_csrf"
CSRF_TRUSTED_ORIGINS = env.list("DJANGO_CSRF_TRUSTED_ORIGINS", default=[])

# ---------------------------------------------------------------------------
# CORS: only the official frontend origins may call the API with credentials.
# ---------------------------------------------------------------------------
CORS_ALLOWED_ORIGINS = env.list("CORS_ALLOWED_ORIGINS", default=[])
CORS_ALLOW_CREDENTIALS = True
CORS_URLS_REGEX = r"^/api/v1/(?!webhooks/).*$"

# ---------------------------------------------------------------------------
# Security headers (TLS terminates at the Caddy reverse proxy, which sets X-Forwarded-Proto)
# ---------------------------------------------------------------------------
SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")
SECURE_CONTENT_TYPE_NOSNIFF = True
SECURE_REFERRER_POLICY = "strict-origin-when-cross-origin"
SECURE_CROSS_ORIGIN_OPENER_POLICY = "same-origin"
X_FRAME_OPTIONS = "DENY"
# Header carrying the visitor IP, set by the reverse proxy (X-Real-IP behind Caddy). Empty = use
# the socket address. Only set it when the app is reachable exclusively through that proxy.
REAL_IP_HEADER = env("REAL_IP_HEADER", default="")

DATA_UPLOAD_MAX_MEMORY_SIZE = 2 * 1024 * 1024
FILE_UPLOAD_MAX_MEMORY_SIZE = 2 * 1024 * 1024
MAX_UPLOAD_IMAGE_BYTES = env.int("MAX_UPLOAD_IMAGE_BYTES", default=5 * 1024 * 1024)

# ---------------------------------------------------------------------------
# Django REST Framework: deny by default, session auth only, camelCase JSON for the SPA
# ---------------------------------------------------------------------------
REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": ["apps.accounts.authentication.StaffSessionAuthentication"],
    "DEFAULT_PERMISSION_CLASSES": ["rest_framework.permissions.IsAuthenticated"],
    "DEFAULT_RENDERER_CLASSES": ["djangorestframework_camel_case.render.CamelCaseJSONRenderer"],
    "DEFAULT_PARSER_CLASSES": [
        "djangorestframework_camel_case.parser.CamelCaseJSONParser",
        "djangorestframework_camel_case.parser.CamelCaseMultiPartParser",
    ],
    "DEFAULT_FILTER_BACKENDS": [
        "django_filters.rest_framework.DjangoFilterBackend",
        "rest_framework.filters.SearchFilter",
        "rest_framework.filters.OrderingFilter",
    ],
    "DEFAULT_PAGINATION_CLASS": "apps.core.pagination.StandardPagination",
    "DEFAULT_THROTTLE_CLASSES": [
        "rest_framework.throttling.AnonRateThrottle",
        "rest_framework.throttling.UserRateThrottle",
        "rest_framework.throttling.ScopedRateThrottle",
    ],
    "DEFAULT_THROTTLE_RATES": {
        "anon": env("THROTTLE_ANON", default="120/min"),
        "user": env("THROTTLE_USER", default="1200/min"),
        "public_form": env("THROTTLE_PUBLIC_FORM", default="10/hour"),
        # Per client IP; a whole office behind one public IP shares it. Guessing one account's
        # password is stopped separately by django-axes (5 failures per account + IP).
        "login": env("THROTTLE_LOGIN", default="100/hour"),
        "password_reset": env("THROTTLE_PASSWORD_RESET", default="20/hour"),
        "email_send": env("THROTTLE_EMAIL_SEND", default="60/hour"),
        "webhook": env("THROTTLE_WEBHOOK", default="600/min"),
        "track": env("THROTTLE_TRACK", default="120/min"),
    },
    # Throttle on REMOTE_ADDR, which ProxyRealIPMiddleware already set to the real client (the raw
    # X-Forwarded-For chain is client-controlled and would let anyone reset their own bucket).
    "NUM_PROXIES": 0,
    "EXCEPTION_HANDLER": "apps.core.exceptions.exception_handler",
    "COERCE_DECIMAL_TO_STRING": False,  # ratings are numbers in the frontend types
    "DATE_FORMAT": "%d/%m/%Y",
    "DATE_INPUT_FORMATS": ["%d/%m/%Y", "iso-8601"],
    "UNAUTHENTICATED_USER": None,
}

# ---------------------------------------------------------------------------
# I18N
# ---------------------------------------------------------------------------
LANGUAGE_CODE = "vi"
TIME_ZONE = "Asia/Ho_Chi_Minh"
USE_I18N = True
USE_TZ = True

# ---------------------------------------------------------------------------
# Static (served by WhiteNoise) & media (Cloudflare R2 in production)
# ---------------------------------------------------------------------------
STATIC_URL = "/static/"
STATIC_ROOT = BASE_DIR / "staticfiles"
MEDIA_URL = "/media/"
MEDIA_ROOT = BASE_DIR / "media"

STORAGES = {
    "default": {"BACKEND": "django.core.files.storage.FileSystemStorage"},
    "private": {
        "BACKEND": "django.core.files.storage.FileSystemStorage",
        "OPTIONS": {"location": BASE_DIR / "media_private"},
    },
    "staticfiles": {"BACKEND": "whitenoise.storage.CompressedManifestStaticFilesStorage"},
}

# ---------------------------------------------------------------------------
# Field-level encryption for personal data (CCCD, addresses, bank accounts).
# Comma-separated Fernet keys; the first encrypts, all decrypt (allows key rotation).
# ---------------------------------------------------------------------------
FIELD_ENCRYPTION_KEYS = env.list("FIELD_ENCRYPTION_KEYS")
# Separate key for deterministic lookup hashes (e.g. duplicate detection on CCCD).
BLIND_INDEX_KEY = env("BLIND_INDEX_KEY")

# ---------------------------------------------------------------------------
# Integrations (all optional in development)
# ---------------------------------------------------------------------------
RESEND_API_KEY = env("RESEND_API_KEY", default="")
RESEND_FROM_EMAIL = env("RESEND_FROM_EMAIL", default="TWings Academy <onboarding@resend.dev>")
# Email delivery provider: "resend" (default) or "smtp" (Office 365 / Exchange / custom SMTP).
EMAIL_PROVIDER = env("EMAIL_PROVIDER", default="resend")
SMTP_HOST = env("SMTP_HOST", default="")
SMTP_PORT = env.int("SMTP_PORT", default=587)
SMTP_USERNAME = env("SMTP_USERNAME", default="")
SMTP_PASSWORD = env("SMTP_PASSWORD", default="")
SMTP_USE_TLS = env.bool("SMTP_USE_TLS", default=True)
SMTP_USE_SSL = env.bool("SMTP_USE_SSL", default=False)
# Corporate training: e-mail domains of our own staff, always allowed in CC next to a client's domains.
CORPORATE_INTERNAL_EMAIL_DOMAINS = env.list("CORPORATE_INTERNAL_EMAIL_DOMAINS", default=[])
# Corporate training (B2B) is TNTalent's service: its e-mails, client pages and documents carry this
# brand (B2C stays TWings). Empty legal details print as blanks to fill in on the documents.
CORPORATE_BRAND_NAME = env("CORPORATE_BRAND_NAME", default="TNTalent")
CORPORATE_BRAND_COLOR = env("CORPORATE_BRAND_COLOR", default="#C8102E")
CORPORATE_FROM_EMAIL = env("CORPORATE_FROM_EMAIL", default="")  # empty: TNTalent <the Resend sender address>
CORPORATE_CONTACT_EMAIL = env("CORPORATE_CONTACT_EMAIL", default="")
# Client requests: deadline = received + these working hours (Mon–Fri, CORPORATE_WORK_HOURS, Vietnam time).
CORPORATE_WORK_HOURS = (8, 17)
CORPORATE_REQUEST_SLA_HOURS = {"urgent": 4, "high": 9, "normal": 27, "low": 45}  # 4 h, 1 / 3 / 5 days
# Two-level approval from these amounts (đồng, VAT included; 0 = one approver): a second, different
# person with corporate.approve_final confirms (apps/corporate/approvals.py).
CORPORATE_SECOND_APPROVAL_FROM = {
    "acceptance": env.int("CORPORATE_SECOND_APPROVAL_ACCEPTANCE", default=100_000_000),
    "expense": env.int("CORPORATE_SECOND_APPROVAL_EXPENSE", default=20_000_000),
}
CORPORATE_PROVIDER = {  # party B on acceptance records; an empty variable keeps the default
    key: env(f"CORPORATE_PROVIDER_{key.upper()}", default="") or default
    for key, default in {
        "legal_name": "Công ty Cổ phần Quản trị Nguồn nhân lực TNTalent",
        "address": "Tòa nhà ROX Tower, số 54A Nguyễn Chí Thanh, Phường Láng Hạ, Hà Nội",
        "phone": "024 7301 6363",
        "tax_code": "",  # unknown yet: printed as a blank to fill in
        "representative": "",
        "title": "",
    }.items()
}
RESEND_WEBHOOK_SECRET = env("RESEND_WEBHOOK_SECRET", default="")

# Bank transaction webhook (SePay-compatible: "Authorization: Apikey <key>")
BANK_WEBHOOK_API_KEY = env("BANK_WEBHOOK_API_KEY", default="")

# Receiving account shown in VietQR codes. Public information, but kept in config, not code.
VIETQR_BANK_BIN = env("VIETQR_BANK_BIN", default="970426")  # MSB
VIETQR_BANK_NAME = env("VIETQR_BANK_NAME", default="MSB")
VIETQR_ACCOUNT_NUMBER = env("VIETQR_ACCOUNT_NUMBER", default="")
VIETQR_ACCOUNT_NAME = env("VIETQR_ACCOUNT_NAME", default="CONG TY CP TWINGS ACADEMY")
VIETQR_TEMPLATE = env("VIETQR_TEMPLATE", default="compact2")
# How long a checkout holds its price, coupon and seat before it is cancelled if unpaid.
CHECKOUT_HOLD_HOURS = env.int("CHECKOUT_HOLD_HOURS", default=72)

# ---------------------------------------------------------------------------
# Moodle LMS: paid orders get a Moodle account + enrolment through Moodle's REST web services.
# Internal URL only (Docker network); empty = LMS integration disabled.
# ---------------------------------------------------------------------------
MOODLE_INTERNAL_URL = env("MOODLE_INTERNAL_URL", default="")  # e.g. http://lms:8080/learn
MOODLE_WS_TOKEN = env("MOODLE_WS_TOKEN", default="")
MOODLE_HOST = env("MOODLE_HOST", default="")  # Moodle's canonical site hostname (Host header)
# Paid orders (B2C) enrolled on Moodle automatically, with the "your course is open" e-mail and Moodle's
# password e-mail. Off while the LMS is not ready: paid orders wait as "pending" (paused) and staff
# may still enrol / e-mail one by hand; turning it on enrols the backlog (sync_lms_enrollments).
LMS_AUTO_ENROLL_ORDERS = env.bool("LMS_AUTO_ENROLL_ORDERS", default=False)
# Admissions: hours to call back a new website lead (working hours 8:00-20:00 local).
LEAD_RESPONSE_HOURS = env.int("LEAD_RESPONSE_HOURS", default=4)
# Canonical address of the public site (canonical URLs, share links, sitemap).
PUBLIC_SITE_URL = env("PUBLIC_SITE_URL", default="https://twings.edu.vn")
MOODLE_STUDENT_ROLE_ID = env.int("MOODLE_STUDENT_ROLE_ID", default=5)  # Moodle's built-in "student"
MOODLE_MANAGER_ROLE_ID = env.int("MOODLE_MANAGER_ROLE_ID", default=1)  # built-in "manager"
MOODLE_TEACHER_ROLE_ID = env.int("MOODLE_TEACHER_ROLE_ID", default=3)  # built-in "editingteacher"

# SSO: TWings is the OAuth 2.0 provider for Moodle's "Log in with TWings" button. Empty secret = off.
SSO_CLIENT_ID = env("SSO_CLIENT_ID", default="moodle")
SSO_CLIENT_SECRET = env("SSO_CLIENT_SECRET", default="")
# Exact callback URLs, e.g. https://<site>/learn/admin/oauth2callback.php for every site hostname
SSO_REDIRECT_URIS = env.list("SSO_REDIRECT_URIS", default=[])

# ---------------------------------------------------------------------------
# Logging: structured to stdout, never log request bodies or secrets.
# ---------------------------------------------------------------------------
LOGGING = {
    "version": 1,
    "disable_existing_loggers": False,
    "formatters": {
        "plain": {"format": "%(asctime)s %(levelname)s %(name)s %(message)s"},
    },
    "handlers": {"console": {"class": "logging.StreamHandler", "formatter": "plain"}},
    "root": {"handlers": ["console"], "level": env("LOG_LEVEL", default="INFO")},
    "loggers": {
        "django.security": {"handlers": ["console"], "level": "WARNING", "propagate": False},
        "axes": {"handlers": ["console"], "level": "WARNING", "propagate": False},
    },
}

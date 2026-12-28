# Pingo handoff • 28 December 2026

**Phase 2A runs locally.** Integration owner Karthikk. Branch `feature/pingo-core`, base `d58aafe5a0622eabe6ed0fb861f4d2defcb6d703` (merged Phase 1). Phase 2A is uncommitted. No deployed URL yet. Target submission is 29 December by 19:00 IST. Read [AGENTS.md](../AGENTS.md), [BACKEND_BIBLE.md](BACKEND_BIBLE.md), [CONTRACT.md](CONTRACT.md) and [DECISIONS.md](DECISIONS.md) before editing.

## Working surface

|Local route|Verified behavior|
|---|---|
|`GET /api/v1/health`|Public PostgreSQL probe, 200 or sanitized 503|
|`GET /api/v1/auth/session`|Public bootstrap with nullable public user and masked csrfToken|
|`POST /api/v1/auth/login`|Seeded students only, required CSRF, session rotation and rolling IP and username limits|
|`POST /api/v1/auth/logout`|Revokes the session and returns a fresh anonymous bootstrap|
|`GET /api/v1/locations`|Student session required, enabled locations and current open capacity|

[Swagger](http://127.0.0.1:8000/api/docs/) and [schema](http://127.0.0.1:8000/api/schema/) are debug-only. [Admin](http://127.0.0.1:8000/admin/) is staff-only and read-only for domain records. No other v1 endpoints are implemented. Contract copies remain byte-identical and describe later phases too.

## Phase 2A • internal interfaces

`core.api.mutation` guards strict DRF POSTs with locked student/session revalidation, 24-hour PostgreSQL replay and resource reauthorization. `core.access` supplies ordered workflow locks and owner, participant and recipient checks. Scope `chat` enforces the rolling 20-send limit. Scope `notice.read` enforces the recipient. These are shared interfaces only. No new routes or comms models.

For existing installations, run `.venv/bin/python manage.py migrate --plan` and `.venv/bin/python manage.py migrate --noinput` from `backend/`. Optional `.venv/bin/python manage.py purge_replays` removes expired replay metadata. Cleanup is unscheduled and key reuse works without it.

## Setup and startup

Use Python 3.11 explicitly. The verified checkout already has `backend/.venv` and an ignored owner-only `backend/.env`. For a fresh checkout with an existing local PostgreSQL database, start at the repository root.

~~~sh
python3.11 check_contract.py
python3.11 -m venv backend/.venv
cd backend
.venv/bin/python -m pip install -r requirements.txt
.venv/bin/python init_local.py
.venv/bin/python manage.py migrate --plan
.venv/bin/python manage.py migrate --noinput
.venv/bin/python manage.py seed_demo
.venv/bin/python manage.py runserver 127.0.0.1:8000
~~~

For subsequent starts from the repository root, run `backend/.venv/bin/python backend/manage.py runserver 127.0.0.1:8000`. Wait for the listening message before smoke tests. No Docker or global installs.

- `init_local.py` creates `.env` from [the example](.env.example) with fresh secrets and refuses to replace an existing file. Process environment takes priority. The local URL `postgresql:////tmp/pingo` uses the `/tmp` Unix socket, default port 5432 and the current OS user. Adjust `DATABASE_URL` privately before migrating on another machine. No SQLite fallback.
- Four synthetic student usernames are `requester_1`, `requester_2`, `runner_1` and `runner_2`. Read the matching `DEMO_<UPPERCASE_USERNAME>_PASSWORD` in the private file using a local editor. Either role is available to each student. Never print or share the file. Seeding preserves existing passwords and disabled locations. Main Gate, North Parcel Desk and Hostel Pickup Point are seeded. No runs or quests are seeded.
- No staff account was seeded. An authorized operator can run `.venv/bin/python manage.py createsuperuser` from `backend/` in a private interactive terminal. Choose a separate identity and unique password. Use a separate browser profile.
- Native PostgreSQL 18.6 has 20 migrations applied through `contenttypes.0002`, `auth.0012`, `admin.0003`, `sessions.0001` and `core.0002_mutation_replay`. Core contains Profile, Location, Run, Quest, Assignment, LoginWindow and Replay. Django supplies User. Comms has no migrations yet.

## Frontend integration

Use one origin. Proxy `/api/` to `http://127.0.0.1:8000`, preserving the full path, Host, Origin, Cookie, Set-Cookie and X-CSRFToken. With a local UI at `http://localhost:5173` the proxy should preserve `Host: localhost:5173`. If the proxy must rewrite Host, add only the exact browser origin to local `CSRF_TRUSTED_ORIGINS` and restart Django. Forward `/admin/` and `/static/` if needed. No CORS or frontend build is configured.

Use relative fetches with credentials. GET `/api/v1/auth/session` first. Keep `data.csrfToken` in memory, send it in `X-CSRFToken` on every JSON POST, and replace it after login and logout. Send `{}` on logout. Refresh the bootstrap on CSRF failure and respect Retry-After. Never cache API responses.

## Checks executed locally

**Phase 2A** used the existing PostgreSQL installation. `manage.py test` passed **79/79** including 35 new tests. Run `manage.py test tests.test_mutations tests.test_mutation_races` to focus on them. Eleven race tests use separate connections. Identical concurrent requests committed once, different bodies gave one 409 and a rollback released the key to a waiter. Tests also covered permission changes during lock waits. Test-only views use an isolated URL configuration. Django removed `test_pingo`.

`manage.py check --database default`, `makemigrations --check --dry-run`, `migrate --check`, strict OpenAPI validation and both contract checks passed. Applying the additive replay migration preserved four profiles, three locations and zero workflow rows. No Phase 2A remote CI run.

### Phase 1 baseline

From `backend/` with `.venv/bin/python` as the interpreter

- `manage.py check --database default`, `manage.py makemigrations --check --dry-run`, `manage.py migrate --check` and `manage.py showmigrations` passed with no pending changes. `manage.py seed_demo` created four students and three locations, then zero and zero on repeat.
- `manage.py test` passed **44/44** on disposable PostgreSQL `test_pingo`, which Django removed. This includes six concurrent login attempts with five allowed, one limited. The local role needs CREATEDB. Never authorize replacement of an existing test database containing work.
- `manage.py spectacular --validate --fail-on-warn --file /dev/null` passed. Both `python3 check_contract.py` and `python3.11 check_contract.py` from the root verified three JSON examples. `-m pip check` found no broken requirements.
- With the development server running, `.venv/bin/python tests/smoke_http.py` passed with two independent cookie jars, including CSRF rejection, login, session, locations, logout, re-login and revocation. Allow 60 seconds between repeated runs for the shared login limit. Swagger HTML, four local assets and the five-path schema returned 200. Generated JavaScript syntax and CSRF interception were checked separately. The browser automation host was unavailable for interactive rendering.
- The first GitHub Actions run exposed a missing admin CSS manifest on clean checkouts. Development and CI use Django static file finders. Production uses WhiteNoise and requires `collectstatic` during the build.
- Local `bash build.sh` with the pinned environment and production flags completed. `manage.py check --deploy` reported only `security.W021` with preload intentionally off. With temporary independent secrets and preload enabled for the check, `check --deploy --fail-level WARNING` passed. Loopback Gunicorn verified proxy headers, secure cookies, protected docs, WhiteNoise and direct 200/503 probes with a valid and an absent database socket. No public TLS or hosting test. Render YAML was checked locally only.

## Next owner and limits

[TEAMMATE_HANDOFF.md](TEAMMATE_HANDOFF.md) gives the communications owner the POST interface and integration examples. Use the reviewed 2A changes once shared. [DECISIONS.md](DECISIONS.md) covers lock order, retries and the core authorization hook. [DEPLOYMENT.md](DEPLOYMENT.md) covers the optional backend-only Render configuration.

Phase 2B can build open Ask → Ping → Add, per-action quotas, transactional eligibility, expiry and capacity decisions with PostgreSQL races. No parcel lifecycle, handover, disputes, communications persistence or additional public endpoints were implemented in 2A. Keep private data synthetic.

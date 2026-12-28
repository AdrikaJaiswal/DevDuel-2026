# Comms handoff • Phase 1

The foundation runs locally on `feature/pingo-foundation`. Wait for Karthikk to share the reviewed commit SHA before branching. The earlier license-only commit lacks the foundation.

## Ownership and branch point

|Owner|Paths and changes|
|---|---|
|Karthikk|`backend/config/`, `backend/core/`, `backend/tests/`, management entry point, environment, dependencies, CI, deployment, integration notes and both contract copies|
|Comms teammate|`backend/comms/` including its tests and migrations, `backend/qa/` and `backend/docs/demo.md`|
|Frontend team|UI and development proxy|

After the commit is shared, fetch the agreed remote in your checkout, verify its SHA and branch from that SHA. Use `git fetch origin` and `git switch -c feature/pingo-comms <shared-sha>` if the shared branch is on your origin. Core continues separately on `feature/pingo-core`. One writer per file. Open a focused PR to the agreed integration branch with migration, test results, pending dependencies and demo notes. Leave settings, parent URLs, contracts and core migrations to Karthikk.

## Setup and checks

From the repository root, use Python 3.11 and an existing local PostgreSQL database. The generated connection assumes Postgres.app on `/tmp` with database `pingo`. Change your private `backend/.env` for another local PostgreSQL connection before migrating.

~~~sh
python3.11 check_contract.py
python3.11 -m venv backend/.venv
cd backend
.venv/bin/python -m pip install -r requirements.txt
.venv/bin/python init_local.py
.venv/bin/python manage.py migrate
.venv/bin/python manage.py seed_demo
.venv/bin/python manage.py runserver 127.0.0.1:8000
~~~

Run setup once. For accounts and frontend calls see [CURRENT_STATE.md](CURRENT_STATE.md). In another terminal from `backend/`, use `.venv/bin/python manage.py check`, `.venv/bin/python manage.py makemigrations --check --dry-run`, `.venv/bin/python manage.py spectacular --validate --fail-on-warn --file /dev/null` and `.venv/bin/python manage.py test`. Use `test comms` to focus on your suite after adding tests. The local role needs permission to create the disposable test database. Use synthetic fixtures only.

## Model and URL boundary

`comms` is installed. Parent routing includes `comms.urls` at `/api/v1/` before core. Add relative Django paths there, e.g. `quests/<uuid:q>/messages`, `notifications` and `notifications/<uuid:n>/read`. No trailing slash. These routes are **pending**. Keep incomplete operations out of the published schema.

~~~python
from django.conf import settings
from core.models import Profile, Location, Run, RunStatus, Quest, QuestStatus, ParcelSize, Assignment
from core.access import public_user, chat_assignment
from core.api import ApiError, ok, mutation
~~~

- Use `settings.AUTH_USER_MODEL` for sender and recipient FKs. Django user PKs are internal. `user.profile.id` is the public UUID. Domain records use UUID PKs.
- `Assignment.quest.requester_id` and `Assignment.run.runner_id` are the two internal participant IDs. A replacement has a new assignment ID. Keep message history tied to the exact assignment.
- Generate `.venv/bin/python manage.py makemigrations comms` and inspect the result before applying. Depend on `("core", "0001_initial")` and Django's swappable user dependency. No dependency on future core migrations. Core has no FK back to comms.
- Message needs assignment, sender, body and creation time. Index `(assignment, created_at, id)`. Notice needs recipient, optional quest, kind, creation and read timestamps. Index `(recipient, created_at, id)`. Protect custody links and keep private messages out of admin.

## Shared Python interfaces

|Call|Behavior|
|---|---|
|`public_user(user)`|Returns only `{id, alias}` from an authorized student's profile.|
|`chat_assignment(*, user, quest_id, assignment_id, for_write=False)`|Returns the exact current Assignment with quest and run, or raises DRF NotFound for invisible, released, disputed, mismatched or closed access. Uncollected work requires a timely OPEN or LOCKED run. Collected custody can outlive run expiry.|
|`ok(data, status=200)`|Returns a DRF Response with data and serverTime. Use 201 for a new message.|
|`ApiError(code, message, status, fields=None)`|Raise for a contract error with a safe public message. The global handler supplies serverTime.|
|`@mutation(scope)`|Currently returns 503 UNAVAILABLE by raising before the view body runs. Transactional replay, rate limits and permission rechecks come in Phase 2.|
|`comms.services.notify(*, recipient_id, kind, quest_id=None)`|Teammate replaces the explicit NotImplementedError with one Notice insert in the caller's transaction. Use the internal User PK and optional quest UUID. Propagate failures. Core will import inside services.|

**Write gate.** `chat_assignment(..., for_write=True)` also raises 503 pending ordered locks and rechecks. Build model, pagination, authorization and service tests independently. Do not bypass either gate to make POSTs appear functional. When enabled, wrap sends and read acknowledgements in `@mutation`, use `Idempotency-Key` and enforce CSRF. Resolve writes inside the transaction. Derive sender from `request.user` and notify only the other participant with kind `MESSAGE` and no body.

## Data and test cases

For GET messages require `assignmentId` and filter by the authorized assignment before pagination. Filter notices by recipient before lookup or marking read. Return newest 30 by descending `(created_at, id)` with an opaque older-page `next` cursor. Trim plain text to 1–300 characters, reject obvious codes, contact links and phone numbers, and never log message content. The UI polls visible chat every two seconds. See [CONTRACT.md](CONTRACT.md) for all kinds and response shapes.

Example future message POST body and notice page, both synthetic

~~~json
{"assignmentId":"a101a101-1234-4134-9123-000000000001","body":"I am near the pickup desk."}
~~~

~~~json
{"data":{"items":[{"id":"b202b202-1234-4134-9123-000000000002","questId":"c303c303-1234-4134-9123-000000000003","kind":"MESSAGE","createdAt":"2026-12-28T12:00:00Z","read":false}],"next":null},"serverTime":"2026-12-28T12:00:01Z"}
~~~

Test outsiders, reassignment, disputes, completion, duplicate timestamps, private read state, repeat sends and Notice rollback. Use `Client(enforce_csrf_checks=True)` and demo profiles with configured usernames and `is_demo=True`. Create Run, Quest and Assignment directly in the test database while lifecycle endpoints are pending. Record blocked integration cases in your PR.

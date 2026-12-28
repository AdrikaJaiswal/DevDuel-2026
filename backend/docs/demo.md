# PINGO communications rehearsal

Tested base `6d8c1b1` on `feature/pingo-comms` with uncommitted C1-C5 changes.
Use PowerShell from `backend`, Python 3.11 and a local PostgreSQL role with database creation rights.
Django starts its own loopback server. No development seed or external server is needed.

## Run the demo

```powershell
.venv/Scripts/python.exe manage.py shell -c "from django.db import connection; from django.core.management import call_command; from uuid import uuid4; connection.settings_dict['TEST']['NAME']='test_c5_'+uuid4().hex; call_command('test', 'comms', 'qa')"
```

For HTTP alone, remove `'comms', ` from the test labels. For full regression use
`call_command('test')` with the same random database setup. Stop if asked to replace any database.
Django migrates and removes the new test database. Keep credentials, cookies and chat out of logs.

## Live HTTP walkthrough

`qa/test_comms_http.py` creates synthetic students and a location. All subsequent actions use
the public API under `/api/v1` with independent cookies, rotated CSRF tokens and UUID intent keys.

1. Sign in the requester, runner and stranger. The runner creates a run. The requester targets it with a quest. Accept the HELD quest as the runner and retain the returned assignmentId.
2. POST to `quests/{q}/messages` as requester. Repeat the identical request with the same key. Both responses must return 201 and the same message. Change the body under that key and expect 409 KEY_REUSED.
3. Fetch the thread with `?assignmentId=...` as runner. Expect one message. Stranger reads and sends must return 404.
4. Fetch `notifications` separately. Expect HELD and one unread MESSAGE for the runner, ACCEPTED for the requester and an empty stranger inbox. Only the runner can POST `notifications/{n}/read`. Retry the acknowledgement.
5. Log out the runner. Thread, inbox and acknowledgement retry must return 401. Requester access and stranger denial must remain unchanged. Sign the runner back in and verify the read flag persists.

## Fixture coverage and integration handoff

`comms/tests.py` uses isolated database state for expiry, collected custody, dispute, completion and replacement.
It checks stale reads, fresh sends and replay, including the former runner's own retry.
Replacement history starts empty and rejects the old cursor. Other cases cover tied timestamps with intervening inserts,
recipient scope, CSRF, throttling, unsafe text, rollback and simultaneous sends on separate PostgreSQL connections.
Filtering obvious codes and links cannot detect every secret.

Karthikk owns the remaining core wiring. `core.workflows` emits HELD and ACCEPTED.
`core.expiry` emits RELEASED, EXPIRED and RUN_ENDED. Both call `core.transitions.record`, which invokes
`comms.services.notify`. Remove the temporary pending-storage fallback during integration.
Chat emits MESSAGE directly. COLLECTED, COMPLETED, CANCELLED, REPORTED and RESOLVED have no core callers
at this base. Repeat lifecycle checks over HTTP when those actions land.
Frontend and phone rehearsal remain pending.

## Observed results

Windows Python 3.11.9 and PostgreSQL passed 12/12 targeted tests (11 comms and one live HTTP)
and 129/129 full regression tests. All five HTTP steps above passed, including one message and one
MESSAGE notice after retry. The fixture checks for revoked access passed. Django removed both disposable databases.

`manage.py check --database default`, `makemigrations --check --dry-run`, `migrate --check`
and `spectacular --validate --fail-on-warn` with a temporary output file passed.
`showmigrations core comms` confirmed core 0001-0003 and comms 0001 applied.
Both working contracts matched byte for byte. Native `check_contract.py` reported
`Missing JSON examples` on CRLF. Running the committed checker against temporary copies
of both HEAD blobs with LF parsed all three examples.

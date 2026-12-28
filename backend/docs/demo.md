# PINGO communications rehearsal

Tested base `3cf918e` on `feature/pingo-comms` with local post-merge compatibility changes.
Use PowerShell from `backend`, Python 3.11 and a local PostgreSQL role with database creation rights.
Django starts its own loopback server. No development seed or external server is needed.

## Run the demo

```powershell
.venv/Scripts/python.exe -X utf8 manage.py shell -c "from django.db import connection; from django.core.management import call_command; from uuid import uuid4; connection.settings_dict['TEST']['NAME']='test_comms_'+uuid4().hex; call_command('test', 'comms', 'qa')"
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

## Live lifecycle checks

The other three HTTP tests each start with an open quest, acceptance and a requester message.
Run the same QA suite above. No manual state changes are needed for these scenarios.

- Collect the parcel. The requester receives COLLECTED. Both participants can still chat.
  Issue the in-app handover value and verify it in memory. Repeat verification with the same key.
  Each participant receives one COMPLETED. Both lose access.
- Report an accepted pickup and repeat the request. Only the other participant receives REPORTED.
  Both lose chat access while the report is open.
- Abort the run twice with the same key. The requester receives one RELEASED. Accept again with a
  replacement runner. The new thread is empty and the previous thread remains inaccessible.
  Cancel twice with the same key. The replacement receives one CANCELLED and loses thread access.

For completion, dispute, abort and reassignment the tests expect 404 on both participants' old
thread reads and fresh sends, plus the original sender's retry. Cancellation checks the new thread read.

## Database and service tests

`comms/tests.py` uses isolated fixtures for expiry, collected custody, replacement cursors and
tied timestamps with intervening inserts. It also exercises strict JSON, CSRF, recipient scope,
throttling, unsafe text and simultaneous sends over separate PostgreSQL connections.
Filtering obvious codes and links cannot detect every secret.

The staff return test uses the resolution service directly with a synthetic authorized operator.
It verifies RESOLVED for both participants and continued chat denial after return.
Injected second-insert failures roll back the first notice and the associated state change
for both resolution and completion. Retrying successfully creates one notice per participant.

## Integrated results

Windows Python 3.11 and PostgreSQL passed 18/18 targeted tests, including four live HTTP tests.
Django checks passed. The local migration plan contained only core 0004 and 0005.
Both applied with existing core and comms row counts unchanged.
`showmigrations core comms` confirmed core 0001-0005 and comms 0001 applied.
`makemigrations --check --dry-run` and `migrate --check` passed.
Strict OpenAPI validation passed for 25 operations using temporary output.
All four comms success examples and both POST examples validated against their schemas.
Native `check_contract.py` reported missing examples on CRLF. Temporary committed LF copies passed
all three examples. Use Python UTF-8 mode for full discovery on Windows because
`tests/test_contract.py` reads the contract using the default encoding.

Frontend and phone rehearsal remain pending.

## Shared test handoff for Karthikk

The default Windows run reported 254 tests, two failures and one CP1252 import error.
With `-X utf8`, full discovery ran 256 tests. 254 passed, two failed and none were skipped.
Django removed the disposable databases. Both failures belong to
`tests/test_hardening.py::CommsBoundaryTests`.

- `test_development_placeholder_is_explicit_and_retries_do_not_repeat_it` expects a warning.
  Real storage inserts one HELD notice across retries and emits no placeholder warning.
- `test_hosted_demo_blocked_and_pending_notice_rolls_back` expects `core.E001`.
  With Notice registered, the hosted-demo storage check correctly returns no issues.

Replace these placeholder expectations with persistence and rollback assertions at integration,
remove the sentinel handling in `core.transitions` and read the frozen contract explicitly as UTF-8
in the shared contract test. The shared files remain unchanged in this branch.

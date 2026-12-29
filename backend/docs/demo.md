# PINGO demo and verification

Follow [local setup](../DEPLOYMENT.md#local-development) and the [three-profile rehearsal](../../frontend/README.md#rehearsal) to demonstrate a pickup. Use synthetic parcels only. Keep passwords, cookies, handover codes and chat out of screenshots and logs.

## Automated checks

From `backend/` with the Python 3.11 virtual environment active, use a local PostgreSQL role that can create a disposable test database. Django starts its own loopback server and removes the test database afterwards. No seed or external server is needed. Stop if prompted to replace an existing database.

```sh
python -X utf8 manage.py test comms qa.test_comms_http
```

Run `python -X utf8 manage.py test` for the full backend suite. Compare API behavior with the [frozen contract](../CONTRACT.md).

## Live HTTP walkthrough

The [HTTP suite](../qa/test_comms_http.py) creates synthetic students and a location. All subsequent actions use
the public API under `/api/v1` with independent cookies, rotated CSRF tokens and UUID intent keys.

1. Sign in the requester, runner and stranger. The runner creates a run. The requester targets it with a quest. Accept the HELD quest as the runner and retain the returned assignmentId.
2. POST to `quests/{q}/messages` as requester. Repeat the identical request with the same key. Both responses must return 201 and the same message. Change the body under that key and expect 409 KEY_REUSED.
3. Fetch the thread with `?assignmentId=...` as runner. Expect one message. Stranger reads and sends must return 404.
4. Fetch `notifications` separately. Expect HELD and one unread MESSAGE for the runner, ACCEPTED for the requester and an empty stranger inbox. Only the runner can POST `notifications/{n}/read`. Retry the acknowledgement.
5. Log out the runner. Thread, inbox and acknowledgement retry must return 401. Requester access and stranger denial must remain unchanged. Sign the runner back in and verify the read flag persists.

## Live lifecycle checks

Lifecycle tests start with an open quest, acceptance and a requester message.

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

The [communications suite](../comms/tests.py) uses isolated fixtures for expiry, collected custody, replacement cursors and
tied timestamps with intervening inserts. It also exercises strict JSON, CSRF, recipient scope,
throttling, unsafe text and simultaneous sends over separate PostgreSQL connections.
Filtering obvious codes and links cannot detect every secret.

The staff return test uses the resolution service directly with a synthetic authorized operator.
It verifies RESOLVED for both participants and continued chat denial after return.
Injected second-insert failures roll back the first notice and the associated state change
for both resolution and completion. Retrying successfully creates one notice per participant.

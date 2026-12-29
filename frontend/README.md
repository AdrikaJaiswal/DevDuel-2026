# PINGO frontend

React 19 + Vite + TypeScript. The wire contract is [CONTRACT.md](CONTRACT.md), which is a
byte-for-byte copy of `backend/CONTRACT.md`. Change both in one reviewed PR or not at all.

## Running it

The UI is same-origin only. Every request is a relative `/api/v1/...` path, so the dev
server proxies to Django:

```sh
cd frontend
npm ci
npm run dev          # http://localhost:5173, proxies /api to 127.0.0.1:8000
```

The proxy preserves the full path, `Host`, `Origin`, `Cookie`, `Set-Cookie` and
`X-CSRFToken`. If it ever has to rewrite `Host`, add the exact browser origin to
`CSRF_TRUSTED_ORIGINS` in the backend's private `.env` and restart Django.

A phone's `localhost` is the phone. Rehearsing on a handset needs a reachable deployment,
not this server.

### Scripts

| Command | Does |
|---|---|
| `npm run dev` | dev server with the `/api` proxy |
| `npm run typecheck` | both tsconfigs, no emit |
| `npm run lint` | ESLint |
| `npm test` | Vitest, jsdom |
| `npm run build` | typecheck then production bundle |

## Layout

```
src/api/        transport, error classification, typed routes, wire types
src/state/      session, locations, polling, server clock, navigation
src/components/ ui primitives and the quest card
src/screens/    one file per screen, plus its tests
src/test/       fixture-only mock API
```

## Rules this code is built around

These come from the contract and the handoff, and they are the reason the code looks
the way it does.

- **No role is ever sent.** One account can run and request. Switching views changes
  nothing on the server.
- **CSRF lives in memory.** `GET /auth/session` runs on load, even anonymously. The token
  goes out as `X-CSRFToken` on every POST including login, and is replaced after login and
  logout. Nothing is written to `localStorage`.
- **One `Idempotency-Key` per deliberate intent.** A key is reused only while a write is
  unconfirmed, and replaced as soon as the server answers definitively. See
  `src/api/client.ts`.
- **The server clock drives every countdown.** `serverTime` from any response sets the
  offset. Hitting zero never changes state; it triggers a refetch.
- **The handover code is a string, in component state, and nowhere else.** It is issued
  only on the requester's tap at the actual exchange, never on mount or from a poll, and
  is cleared on exit, expiry, reassignment, hold, logout and completion.
- **Comms is not integrated.** Chat and notices render as unavailable. There is no
  placeholder conversation and no unread count.

## What is not done

Honest list, because the contract's rules make overclaiming expensive.

- **Nothing has been tested against a live backend.** The machine this was built on has
  no PostgreSQL and no Python 3.11, so `backend/.venv` and `backend/.env` do not exist
  here. All green results below are fixture-only.
- **Chat and notices are stubs.** `GET/POST /quests/{q}/messages` and
  `GET /notifications`, `POST /notifications/{n}/read` are typed in `src/api/endpoints.ts`
  and unused. The teammate owns these four operations.
- **No phone-width or screen-reader rehearsal.** The CSS targets 320–412 px and the
  controls are labelled and focusable, but nobody has checked it on a real handset.
- **`onHold` clearing the code is implemented but not covered by a test.** It needs a
  poll cycle to trigger, which a unit test should not depend on. Verify it by hand.
- **Reports do not show review status.** The contract returns only `{id, status:"OPEN"}`
  and resolution is staff-only in Django Admin, so there is nothing to display yet.

## Verifying by hand

Once a backend is reachable, in two separate browser profiles:

1. Runner signs in, opens a 1-slot run for 10 minutes.
2. Two requesters target that run with different labels. Expect one hold and one `FULL`
   that creates nothing.
3. Runner converts the held one, locks, collects. The winner generates the code at the
   gate; the runner types all six digits. Both see COMPLETED after a refresh.
4. Repeat with an open request instead of a targeted one.
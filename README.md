<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="frontend/src/assets/pingo.svg" />
  <img alt="P!NGO — No texts. Just tap." src="https://img.shields.io/badge/P!NGO-NO%20TEXTS.%20JUST%20TAP.-141414?style=for-the-badge&labelColor=f4ff29&color=141414" />
</picture>

<br />

<img src="frontend/src/assets/avatar.svg" alt="PINGO retro pixel avatar" width="84" />

<h3><code>No texts. Just tap.</code></h3>

<p>
  <strong>Structured, voluntary campus parcel pickup coordination.</strong><br />
  Built for the <strong>Lambda Hackathon at IIT Hyderabad</strong> &mdash; Theme: <em>Beyond the Group Chat</em>.
</p>

<p>
  <a href="https://pingo-0lue.onrender.com"><img src="https://img.shields.io/badge/LIVE_DEMO-OPEN_PINGO-141414?style=for-the-badge&labelColor=f4ff29" alt="Live Demo — Open PINGO" /></a>
  <a href="https://drive.google.com/file/d/1_HJ6FT9Oc6Be8-Pz8u_0tU9yj22yyeRx/view?usp=sharing"><img src="https://img.shields.io/badge/DEMO_VIDEO-WATCH_WALKTHROUGH-f4ff29?style=for-the-badge&labelColor=141414" alt="Demo Video — Watch Walkthrough" /></a>
</p>

<p>
  <img src="https://img.shields.io/badge/Python-3.11-141414?style=flat-square&labelColor=f4ff29" alt="Python 3.11" />
  <img src="https://img.shields.io/badge/Django-5.2.20_LTS-141414?style=flat-square&labelColor=f4ff29" alt="Django 5.2.20 LTS" />
  <img src="https://img.shields.io/badge/React-19_%2B_TS_5.9-141414?style=flat-square&labelColor=f4ff29" alt="React 19 and TypeScript 5.9" />
  <img src="https://img.shields.io/badge/PostgreSQL-Transactions_%26_Locks-141414?style=flat-square&labelColor=f4ff29" alt="PostgreSQL" />
  <img src="https://img.shields.io/badge/API_Contract-v1_%7C_25_ops-141414?style=flat-square&labelColor=f4ff29" alt="API Contract v1, 25 operations" />
  <img src="https://img.shields.io/badge/Local_Tests-268_BE_%7C_46_FE-141414?style=flat-square&labelColor=f4ff29" alt="268 backend tests and 46 frontend tests passed locally" />
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-141414?style=flat-square&labelColor=f4ff29" alt="MIT License" /></a>
</p>

<p>
  <a href="#2-live-deployment--demo">Live Demo</a> &middot;
  <a href="#4-how-pingo-works">How It Works</a> &middot;
  <a href="#6-system-architecture">Architecture</a> &middot;
  <a href="#9-local-installation-and-setup">Local Setup</a> &middot;
  <a href="#10-demo-accounts">Demo Accounts</a> &middot;
  <a href="#11-api-documentation">API</a> &middot;
  <a href="#12-security-and-edge-case-handling">Security</a> &middot;
  <a href="#13-testing-and-verification">Verification</a>
</p>

</div>

---

## 1. Project Introduction

**PINGO** replaces unstructured WhatsApp group coordination for campus parcel pickups with a structured, time-bounded, single-origin web application. Students can volunteer to collect prepaid parcels during a short pickup run (**PICKR**) or request a pickup at a campus gate or parcel desk (**PINGR**) using the same account.

Everything is built around strict server-authoritative state: temporary slot reservations, PostgreSQL row-level locking to eliminate double-booking races, assignment-scoped private messaging, persistent notifications, and HMAC-protected single-use handover codes that confirm physical receipt between students.

> **30-second judge summary:** One student opens a 5/10/15-minute run with 1–5 parcel slots. Another taps to reserve a slot (held for up to 60 seconds) or posts an open request. The runner accepts atomically, chats strictly within that assignment, marks physical collection, and closes the handover only after entering the requester's 6-digit in-person receipt code. If a run expires or is aborted, collected parcels stay preserved and uncollected requests recover cleanly.

---

## 2. Live Deployment & Demo

Judges can evaluate the **hosted application directly in the browser over HTTPS** &mdash; no local installation or dependency setup is required. ([Section 9](#9-local-installation-and-setup) is only needed if you want to run PINGO from source locally.)

| Resource | Link | Details |
| :--- | :--- | :--- |
| **Live Application** | [https://pingo-0lue.onrender.com](https://pingo-0lue.onrender.com) | Deployed on Render over HTTPS (single-origin) |
| **Demonstration Video (3–5 min)** | [Watch Walkthrough on Google Drive](https://drive.google.com/file/d/1_HJ6FT9Oc6Be8-Pz8u_0tU9yj22yyeRx/view?usp=sharing) | Guided end-to-end product walkthrough |
| **Interactive API Docs (Local)** | `http://127.0.0.1:8000/api/docs/` | Local only when `DEBUG=true` (disabled on the live deployment) |
| **Frozen API Contract** | [backend/CONTRACT.md](backend/CONTRACT.md) | Byte-identical copy at [frontend/CONTRACT.md](frontend/CONTRACT.md) |

- **Hosted Stack:** React and TypeScript frontend served with a Django backend on **Render**, backed by a **Neon PostgreSQL** database.
- **Single-Origin Delivery:** Gunicorn serves the Django app and REST API alongside static Vite assets delivered by WhiteNoise under the same HTTPS origin.
- **Free-Tier Cold Start:** The hosted service runs on Render's free tier, so the first request after a period of inactivity may take a moment to wake up before responding.
- **Judge Access (No Setup Needed):** Open [https://pingo-0lue.onrender.com](https://pingo-0lue.onrender.com), select **PLAY!**, and sign in with the synthetic demo credentials supplied privately with our submission (never posted in this public repository). To test both roles side by side (`PICKR` and `PINGR`), open a second browser profile or incognito window and sign in with a second demo account.

---

## 3. Problem Statement & Motivation

**Theme:** *Beyond the Group Chat* &mdash; replacing fragile campus workflows currently duct-taped together with WhatsApp groups and Google Forms.

On residential campuses, parcel pickup points are often far from hostels and academic blocks. Students coordinate pickups inside high-volume group chats where:

- **Availability disappears in chat noise** &mdash; messages like *"at Main Gate for 10 mins"* get buried minutes later.
- **Race conditions over limited capacity** &mdash; multiple students reply to the same runner at once with no reliable way to know who got the slot.
- **No custody or completion tracking** &mdash; requesters cannot verify whether a parcel is still waiting, already picked up, or stuck after a runner leaves.
- **Over-exposure of sensitive details** &mdash; order references, phone numbers, and chat threads remain visible in public group histories long after handover.
- **No recovery path for disputes or cancellations** &mdash; abandoned pickups leave no audit trail or structured resolution.

| Workflow Concern | WhatsApp Groups / Google Forms | PINGO |
| :--- | :--- | :--- |
| Runner availability | Free-text message, quickly buried | Structured 5 / 10 / 15 min runs with live free-slot counts |
| Slot contention | First-to-read replies, frequent double-booking | Server-side 60s holds & PostgreSQL row-locked atomic acceptance |
| Pickup request intake | Scattered DMs or unvalidated forms | Strict prepaid + authorized checklist with `PKG-...` synthetic reference |
| Private coordination | Group-wide exposure or personal phone sharing | Assignment-scoped plain-text chat; revoked on completion, release, or dispute |
| Physical handover | Informal *"got it"* message | 6-digit single-use HMAC-protected receipt code issued by the requester |
| Run expiry / abort | Requests silently dropped | Automatic reconciliation; uncollected work returns cleanly, collected parcels stay intact |
| Disputes & safety | Screenshots forwarded to admins | Freeze toggle (`onHold`), immediate code invalidation, audited staff admin actions |

---

## 4. How PINGO Works

PINGO has two activities inside a **single student account**. Users never send a role or actor ID to authorize an action &mdash; permissions derive from ownership and the active database link.

<div align="center">

| <img src="frontend/src/assets/pickr-button.svg" alt="PICKR button" width="210" /> | <img src="frontend/src/assets/pingr-button.svg" alt="PINGR button" width="210" /> |
| :---: | :---: |
| **PICKR &mdash; Collect for others** | **PINGR &mdash; Request pickup** |
| Opens a capacity-limited run (1–5 parcels, 5/10/15 min) at a campus pickup point, accepts holds or open requests, collects parcels, and verifies handover codes. | Reserves a free slot on an active run (held up to 60s) or posts a 30-min open request, chats with the assigned runner, and issues a 6-digit receipt code in person. |

</div>

> **Terminology note:** An earlier prototype reversed the labels `PICKR` and `PINGR`. The integrated contract and UI explicitly label them **"Collect for others" (`PICKR` / runner)** and **"Request pickup" (`PINGR` / requester)**.

### End-to-End Pickup Flow

```mermaid
sequenceDiagram
    autonumber
    participant P as PICKR (Runner)
    participant API as Django API + PostgreSQL
    participant G as PINGR (Requester)

    P->>API: POST /api/v1/runs (location, capacity 1-5, 5/10/15 min)
    API-->>P: 201 OPEN run (expiresAt)

    G->>API: GET /api/v1/locations & GET /api/v1/runs?locationId=...
    G->>API: POST /api/v1/quests (prepaid, authorized, PKG-ref, optional runId)
    alt Targeted run has free slot
        API-->>G: 201 HELD (holdUntil <= 60s or run expiry)
    else Targeted run is full
        API-->>G: 409 FULL (nothing created)
    else No runId supplied
        API-->>G: 201 PENDING (30 min open request)
    end

    P->>API: POST /api/v1/quests/{q}/accept (runId, expectedStatus)
    API-->>P: 200 ACCEPTED + assignmentId (atomic, row-locked)

    G->>API: POST /api/v1/quests/{q}/messages (assignmentId, plain text)
    P->>API: GET /api/v1/quests/{q}/messages (2s polling while open)

    P->>API: POST /api/v1/runs/{r}/lock (optional: stop new intake, release holds)
    P->>API: POST /api/v1/quests/{q}/collect (assignmentId, authorized: true)
    API-->>P: 200 COLLECTED (survives run expiry or abort)

    Note over G,P: Physical handover in person
    G->>API: POST /api/v1/quests/{q}/code
    API-->>G: 200 6-digit one-time code (5 min TTL, HMAC-stored)
    P->>API: POST /api/v1/quests/{q}/verify (assignmentId, 6 digits)
    API-->>P: 200 COMPLETED (code consumed, chat closed, notices persisted)
```

### Quest & Run State Lifecycle

```mermaid
stateDiagram-v2
    direction LR
    [*] --> PENDING: Ask (no runId)
    [*] --> HELD: Ask (target runId)
    HELD --> PENDING: Hold expires / skipped / run locked or aborted
    PENDING --> EXPIRED: 30 min deadline elapsed
    HELD --> EXPIRED: Quest deadline elapsed on release
    PENDING --> CANCELLED: Requester cancels
    HELD --> CANCELLED: Requester cancels
    PENDING --> ACCEPTED: Runner accepts
    HELD --> ACCEPTED: Holding runner accepts
    ACCEPTED --> PENDING: Cancelled / run expired or aborted (uncollected)
    ACCEPTED --> EXPIRED: Released after quest deadline
    ACCEPTED --> COLLECTED: Runner confirms authorized pickup
    COLLECTED --> COMPLETED: Runner verifies 6-digit handover code
    COLLECTED --> CANCELLED: Staff resolves dispute as documented return
    COLLECTED --> COMPLETED: Staff resolves dispute as documented delivery
```

Runs transition across `OPEN` &rarr; `LOCKED` &rarr; `CLOSED` (once empty), or terminate in `EXPIRED` / `ABORTED` while keeping any already `COLLECTED` parcels linked for handover.

---

## 5. Features

Every feature below is implemented in the current repository and wired end to end between the React frontend and Django backend:

- **Session-based authentication** &mdash; Same-origin HTTP-only cookies, CSRF token bootstrap and rotation on login/logout, explicit session-key cycling on same-user re-login, and logout revocation.
- **Campus pickup locations** &mdash; Server-managed pickup points (`Main Gate`, `North Parcel Desk`, `Hostel Pickup Point` seeded) with live global counts of open runs and available slots.
- **Live availability through adaptive polling** &mdash; Visible activity views poll every `5s`, active chat threads poll every `2s`, requests never overlap, hidden tabs pause polling, mutations trigger immediate refresh, and errors apply exponential backoff up to `30s`.
- **Capacity-based collection runs** &mdash; One live (`OPEN` or `LOCKED`) run per runner enforced by PostgreSQL partial unique constraint, with capacity `1–5` and durations of `5`, `10`, or `15` minutes.
- **Temporary reservations** &mdash; Targeting a run reserves a slot for up to `60s` (capped at run expiry) with a server-offset countdown.
- **Open pickup requests** &mdash; Requests without a target run stay `PENDING` for `30` minutes and surface in eligible runners' candidate queues (holds first, then open requests).
- **Atomic acceptance and conflict prevention** &mdash; Row-level locking prevents overselling slots or double-accepting requests; stale holds and full runs return explicit `409` / `410` errors.
- **Assignment-specific private messaging** &mdash; Plain-text messages (`1–300` chars) bound to an exact `assignmentId`, filtered against obvious numeric codes/contact links/HTML/control characters, and locked out on completion, release, or dispute.
- **Persistent notifications** &mdash; Durable PostgreSQL inbox covering 11 event kinds (`HELD`, `RELEASED`, `ACCEPTED`, `COLLECTED`, `COMPLETED`, `CANCELLED`, `EXPIRED`, `MESSAGE`, `REPORTED`, `RESOLVED`, `RUN_ENDED`) with cursor pagination and idempotent read acknowledgements.
- **Collection and custody tracking** &mdash; Explicit `authorized: true` confirmation at collection transitions the parcel to `COLLECTED`; custody persists even if the parent run expires or is aborted.
- **One-time receipt confirmation** &mdash; Requester-issued 6-digit code (`secrets.randbelow`), HMAC-SHA256 stored per assignment generation, 5-minute TTL, 30-second reissue cooldown, 5-attempt lockout for 10 minutes, and never redisclosed on replay.
- **Cancellation and expiry recovery** &mdash; Request-time and scheduled (`reconcile_expiry`) reconciliation releases stale holds and uncollected assignments cleanly back to `PENDING` or `EXPIRED`; per-run skips exclude dismissed requests from that run's candidate preview.
- **Disputes and administrative resolution** &mdash; Participants can file a dispute (`UNRESPONSIVE`, `UNSAFE`, `WRONG_PARCEL`), which sets `onHold`, freezes chat/mutations, clears any live handover digest via PostgreSQL trigger, and routes resolution to staff-only Django admin actions.
- **Persistent activity history** &mdash; Tabbed **Pending / Active / History** views with exact status badges and cursor-based pagination (newest 30 per page for chat/notices; lists capped at 100 newest).
- **Responsive mobile-first interface** &mdash; Black-and-yellow retro arcade UI adapted from the team's Figma design with locally hosted `Pixelify Sans` and `DotGothic16` WOFF2 fonts, 44px minimum touch targets, visible focus rings, status text alongside color, reduced-motion support, and clean layout down to 320px.

---

## Original UI/UX Design

PINGO's retro pixel-art visual identity, custom branding (`PICKR` and `PINGR`), screen layouts, and end-to-end user flows were conceptualized and designed from scratch by our team in Figma before implementation.

- **Official Figma Design File:** [View PINGO Design System & Prototypes on Figma](https://www.figma.com/design/oxRa82JwadC6Z1P4jj0D7J/Dev-Duel?node-id=0-1&t=ttxJImDGjd7xLI6K-1)

---

## 6. System Architecture

```mermaid
flowchart LR
    subgraph Client["Student Browser (Mobile-First SPA)"]
        UI["React 19 + TypeScript + Vite<br/>Adaptive Polling (5s / 2s)<br/>In-memory CSRF + UUID Idempotency Keys"]
    end

    subgraph Web["Single-Origin Django 5.2 LTS Service (Gunicorn)"]
        MW["Middleware<br/>ApiResponse (no-store, UTC)<br/>CSRF & Session Auth<br/>WhiteNoise Static Assets"]
        API["REST API (/api/v1)<br/>core (21 ops) + comms (4 ops)<br/>drf-spectacular (DEBUG only)"]
        ADMIN["Django Admin (/admin)<br/>Audited Staff Resolution<br/>Separate Browser Profile"]
        SPA["SPA Shell Views<br/>Uncached index.html for<br/>known useNav() routes"]
    end

    subgraph DB["PostgreSQL"]
        DATA["core & comms Tables<br/>Check & Partial Unique Constraints<br/>Handover Invalidation Triggers<br/>Replay & LoginWindow Tables"]
    end

    subgraph Ops["Scheduled Maintenance Commands"]
        EXP["reconcile_expiry<br/>(every minute)"]
        PRG["purge_replays<br/>(periodic 24h cleanup)"]
    end

    UI -->|"Same-origin cookies<br/>/api/v1/* + X-CSRFToken"| MW
    UI -->|"Static JS/CSS/WOFF2/SVG<br/>/static/pingo/assets/*"| MW
    MW --> API
    MW --> SPA
    ADMIN --> DATA
    API -->|"Ordered Row Locks<br/>(Run -> Quest -> Assignment)"| DATA
    EXP --> DATA
    PRG --> DATA
```

### Architectural & Integrity Boundaries

- **Single-origin deployment** &mdash; In production, Django serves the uncached SPA `index.html` for known client routes (`useNav()`), WhiteNoise serves versioned Vite bundles at `/static/pingo/assets/`, and `/api/v1` handles API calls on the same origin. Unknown `/api/`, `/admin/`, and missing asset paths never fall through to the SPA shell.
- **Database-enforced invariants (`core.0001_initial`–`0005`)** &mdash; PostgreSQL enforces one-to-one `User`–`Profile`, run capacity `1–5`, positive lifetimes, one live run per runner, one active assignment per quest, synthetic `^PKG-[A-Z0-9]{4,12}$` format, one unresolved report per quest, strict `HELD`/`ACCEPTED`/`COLLECTED`/`COMPLETED` linkage rules, handover digest format/attempt/consumption constraints, and triggers that wipe handover digests on dispute holds or custody-link updates even during bulk SQL updates.
- **Application-enforced transactions** &mdash; All multi-row workflows acquire locks in deterministic ascending UUID order (`Run → Quest → Assignment → Handover`), re-read state and server time after waits, and roll back state changes, events, notices, and replay metadata atomically on failure (retrying deadlocks/serialization failures at most twice before returning `503`).
- **Visual identity assets** &mdash; The frontend preserves the original retro arcade SVGs under `frontend/src/assets/` (`pingo.svg`, `pickr.svg`, `pingr.svg`, `intro.svg`, `avatar.svg`, `pickr-button.svg`, `pingr-button.svg`) and self-hosts `DotGothic16` and `Pixelify Sans` subsets with accompanying licenses.

---

## 7. Technology Stack

Exact versions verified from [backend/requirements.txt](backend/requirements.txt), [frontend/package.json](frontend/package.json), [render.yaml](render.yaml), and [.github/workflows/backend.yml](.github/workflows/backend.yml):

| Layer | Technology & Version | Role |
| :--- | :--- | :--- |
| **Frontend Runtime** | React `^19.3.1`, React DOM `^19.3.1` | Component UI, context state, adaptive polling |
| **Language & Build** | TypeScript `^5.9.3`, Vite `^8.4.6` | Strict type-checking, dev proxy, production asset bundling |
| **Styling & Typography** | Vanilla CSS (`theme.css`), Fontsource `DotGothic16` & `Pixelify Sans` (local WOFF2) | Black-and-yellow retro arcade design, responsive down to 320px |
| **Frontend Testing & Lint** | Vitest `^5.1.2`, React Testing Library `^16.3.3`, `@testing-library/jest-dom` `^8.0.0`, `@testing-library/user-event` `^14.6.15`, `jsdom` `^29.1.1`, ESLint `^10.17.0` | Unit/component/state tests and static lint checks |
| **Backend Runtime** | Python `3.11` (pinned `3.11.16` in `render.yaml`) | Server runtime |
| **Backend Framework** | Django `5.2.20` (LTS), Django REST Framework `3.18.3` | ORM, sessions, CSRF, admin actions, REST views & serializers |
| **API Schema & Docs** | `drf-spectacular` `0.30.0`, `drf-spectacular-sidecar` `2026.10.1`, `jsonschema` `4.26.0`, `PyYAML` `6.0.5` | OpenAPI 3 generation and local Swagger UI (enabled only in `DEBUG=true`) |
| **Database Driver & DB** | `psycopg` `3.3.11` (`psycopg-binary` `3.3.11`), PostgreSQL (`postgres:18.6` in CI) | ACID transactions, row locks, constraints, PL/pgSQL triggers |
| **Config & Serving** | `django-environ` `0.14.0`, Gunicorn `27.0.1`, WhiteNoise `6.12.0` | Env parsing, WSGI production server, compressed static manifest serving |
| **Deployment & CI** | Render Blueprint (`render.yaml`), GitHub Actions (`.github/workflows/backend.yml`) | Single-origin service definition and automated Postgres CI pipeline |

---

## 8. Environment Configuration

Local configuration uses [backend/.env.example](backend/.env.example) copied and populated with fresh random values by [backend/init_local.py](backend/init_local.py) (creates an owner-only `0600` file at `backend/.env`). **Never commit real `.env` files, passwords, keys, cookies, or database URLs.**

When `DEBUG=false` is explicitly set in the process environment, Django skips loading `backend/.env` so production never pulls secrets from a local file.

| Variable | Scope | Example / Default | Purpose |
| :--- | :--- | :--- | :--- |
| `DATABASE_URL` | Required | `postgresql:////tmp/pingo` (local socket) | PostgreSQL connection URL. Use percent-encoded credentials and TLS in production. |
| `DEBUG` | Required | `true` (local) / `false` (prod) | Toggles debug mode, Swagger routes, and secure cookie/HSTS enforcement. |
| `ALLOWED_HOSTS` | Required | `localhost,127.0.0.1,[::1]` | Explicit comma-separated hostnames (no ports, no leading dots or wildcards). |
| `CSRF_TRUSTED_ORIGINS` | Optional / Prod | *(empty locally)* | Explicit `https://` origins (no paths) required when serving behind HTTPS. |
| `TRUST_PROXY_HTTPS` | Optional / Prod | `false` (local) / `true` (Render) | Enables `SECURE_PROXY_SSL_HEADER` (`X-Forwarded-Proto: https`) behind a trusted edge. Exempts `/api/v1/health` from redirects for direct probes. |
| `HSTS_PRELOAD` | Optional / Prod | `false` | When `true` in production, switches HSTS from 1 hour to 1 year and adds `preload`. |
| `SECRET_KEY` | Required | *(generated by `init_local.py`)* | Django signing & replay HMAC secret. Must be distinct from `HANDOVER_SECRET` and >= 50 chars in prod. |
| `HANDOVER_SECRET` | Required | *(generated by `init_local.py`)* | Independent HMAC-SHA256 secret for 6-digit handover codes. >= 50 chars in prod. |
| `DEMO_MODE` | Required | `true` (local) / `false` (default prod) | Enables synthetic student login and `seed_demo`. |
| `DEMO_REQUESTER_1_PASSWORD` | Demo seed | *(generated by `init_local.py`)* | Password for `requester_1` (`Amber Kite`), >= 16 random chars. |
| `DEMO_REQUESTER_2_PASSWORD` | Demo seed | *(generated by `init_local.py`)* | Password for `requester_2` (`Blue Finch`), >= 16 random chars. |
| `DEMO_RUNNER_1_PASSWORD` | Demo seed | *(generated by `init_local.py`)* | Password for `runner_1` (`Silver Fox`), >= 16 random chars. |
| `DEMO_RUNNER_2_PASSWORD` | Demo seed | *(generated by `init_local.py`)* | Password for `runner_2` (`Green Comet`), >= 16 random chars. |
| `PINGO_DEV_API` | Optional (FE) | `http://127.0.0.1:8000` | Overrides Vite's `/api` dev proxy target (`frontend/vite.config.ts`). |
| `PINGO_PREBUILT_FRONTEND` | Optional (Build) | `0` | Set to `1` when running `backend/build.sh` with a prebuilt `frontend/dist/`. |
| `PYTHON_VERSION` | Render Blueprint | `3.11.16` | Target Python runtime for Render builds (`render.yaml`). |

---

## 9. Local Installation and Setup

All commands below were verified against the actual scripts in this repository (`backend/init_local.py`, `backend/manage.py`, `backend/build.sh`, `frontend/package.json`, `check_contract.py`).

### Prerequisites

- **Python** `3.11` (with `venv` and `pip`)
- **Node.js** `24` and **npm**
- **PostgreSQL** running locally (CI tests against PostgreSQL `18.6`; Postgres.app or standard local PostgreSQL both work)
- **Git**

### Step 1: Clone the Repository

```sh
git clone https://github.com/AdrikaJaiswal/DevDuel-2026.git
cd DevDuel-2026
```

### Step 2: Verify API Contract Sync

```sh
python3.11 check_contract.py
```

Expected output: `Contracts identical. 2 JSON examples parse. API behavior untested.`

### Step 3: Create the Local PostgreSQL Database

Create a dedicated local database named `pingo`:

```sh
createdb pingo
```

*(If your PostgreSQL installation uses TCP authentication instead of a Unix socket, note your local role/host/port for Step 5.)*

### Step 4: Set Up the Python Virtual Environment & Backend Dependencies

```sh
python3.11 -m venv backend/.venv
source backend/.venv/bin/activate
pip install -r backend/requirements.txt
```

*(On Windows PowerShell, activate with `backend\.venv\Scripts\Activate.ps1`.)*

### Step 5: Generate Local Environment Config (`backend/.env`)

Run [backend/init_local.py](backend/init_local.py) from inside `backend/`. It copies [backend/.env.example](backend/.env.example), generates cryptographically random values for `SECRET_KEY`, `HANDOVER_SECRET`, and the four `DEMO_*_PASSWORD` entries, sets file permissions to `0600`, and refuses to overwrite an existing `.env`:

```sh
cd backend
python init_local.py
```

Check `DATABASE_URL` inside `backend/.env` before migrating:

- **Postgres.app (default Unix socket at `/tmp`):** `DATABASE_URL=postgresql:////tmp/pingo` works out of the box.
- **Standard Homebrew / Linux TCP PostgreSQL:** Update `DATABASE_URL` in `backend/.env` to match your local connection string, e.g.:
  `DATABASE_URL=postgresql://<db_user>:<db_password>@127.0.0.1:5432/pingo`
  *(Percent-encode special characters in `<db_password>`.)*

### Step 6: Run Database Migrations & Seed Demo Data

Still inside `backend/`:

```sh
python manage.py migrate --plan
python manage.py migrate --noinput
python manage.py seed_demo
```

`seed_demo` creates 4 synthetic students and 3 campus pickup locations (`Main Gate`, `North Parcel Desk`, `Hostel Pickup Point`).

### Step 7: Start the Backend Server

From `backend/` (with the virtual environment active):

```sh
python manage.py runserver 127.0.0.1:8000
```

### Step 8: Install Frontend Dependencies & Start Vite Dev Server

Open a **second terminal** from the repository root:

```sh
cd frontend
npm ci
npm run dev
```

*(Skip `npm ci` on subsequent starts if `frontend/package-lock.json` has not changed. Vite proxies `/api` to `http://127.0.0.1:8000` without rewriting path, `Host`, or `Origin`.)*

### Local URLs

| Service | URL | Notes |
| :--- | :--- | :--- |
| **PINGO Web App (Dev)** | `http://localhost:5173` | Open separate browser profiles per demo account |
| **Health Check** | `http://127.0.0.1:8000/api/v1/health` | Returns `{"data":{"ok":true},...}` (HTTP 503 if DB down) |
| **Swagger UI** | `http://127.0.0.1:8000/api/docs/` | Local sidecar assets; available only when `DEBUG=true` |
| **OpenAPI Schema** | `http://127.0.0.1:8000/api/schema/` | Raw OpenAPI 3 schema; available only when `DEBUG=true` |
| **Django Admin** | `http://127.0.0.1:8000/admin/` | Staff-only; use a separate browser profile from student sessions |

### Running Tests & Production Build

```sh
# From repository root: contract sync
python3.11 check_contract.py

# From backend/ (venv active): schema, OpenAPI & full backend test suite
python manage.py check
python manage.py makemigrations --check --dry-run
python manage.py migrate --check
python manage.py spectacular --validate --fail-on-warn --file /dev/null
python -X utf8 manage.py test

# Or run just the comms + HTTP QA subset
python -X utf8 manage.py test comms qa.test_comms_http

# From frontend/: typecheck, lint, unit/component tests, production build
npm run typecheck
npm run lint
npm test
npm run build
```

*(For testing Django + Gunicorn + WhiteNoise serving the built frontend on one origin, run `bash backend/build.sh` with `DEBUG=false` and production-valid env vars, then start `cd backend && gunicorn config.wsgi:application --bind 0.0.0.0:8000`.)*

### Troubleshooting

| Symptom | Likely Cause & Fix |
| :--- | :--- |
| `OperationalError: connection to server on socket "/tmp/.s.PGSQL.5432" failed` | Your PostgreSQL server uses a different socket path or TCP port. Update `DATABASE_URL` in `backend/.env` (e.g. `postgresql://<user>@127.0.0.1:5432/pingo`) and ensure Postgres is running. |
| `ImproperlyConfigured: Set distinct non-empty SECRET_KEY and HANDOVER_SECRET` | `backend/.env` was not initialized. Run `python init_local.py` from `backend/`. |
| `CommandError: Supply a random password of at least 16 characters` | One of the `DEMO_*_PASSWORD` values in `backend/.env` is empty or shorter than 16 chars. Run `init_local.py` on a fresh file or populate it locally. |
| `Refusing non-development seeding without --allow-production` | `DEBUG=false` is set in your shell. Unset it or verify you are targeting an approved demo DB before passing `--allow-production`. |
| `403 CSRF` or unexpected logout during testing | Always use separate browser profiles for concurrent student accounts (and a separate profile for Django Admin). Cookies are shared per profile. |
| `permission denied to create database` when running `manage.py test` | Your local PostgreSQL role needs `CREATEDB` privilege to spin up and tear down the disposable test database. |
| Port `5173` already in use | Vite runs with `strictPort: true`. Stop the existing process on `5173` before running `npm run dev`. |
| Frontend gets `502` on `/api/*` | Confirm Django is running on `127.0.0.1:8000` (or set `PINGO_DEV_API` to match your local Django port). |

---

## 10. Demo Accounts

Seeding creates **4 synthetic non-staff student accounts** (defined in [backend/config/settings.py](backend/config/settings.py)) and **3 pickup locations** (`Main Gate`, `North Parcel Desk`, `Hostel Pickup Point`). **Every student account can act as either PICKR or PINGR.**

| Username | Public Alias | Password Env Var (in your private `backend/.env`) |
| :--- | :--- | :--- |
| `requester_1` | `Amber Kite` | `DEMO_REQUESTER_1_PASSWORD` |
| `requester_2` | `Blue Finch` | `DEMO_REQUESTER_2_PASSWORD` |
| `runner_1` | `Silver Fox` | `DEMO_RUNNER_1_PASSWORD` |
| `runner_2` | `Green Comet` | `DEMO_RUNNER_2_PASSWORD` |

> No passwords are checked into Git. Read your locally generated passwords privately from `backend/.env` after running `init_local.py`.

### Quick 3-Profile Rehearsal

1. Open **3 separate browser profiles** at `http://localhost:5173` (e.g., `runner_1`, `requester_1`, `requester_2`).
2. As `runner_1`: choose **PICKR / Collect for others** &rarr; open a **1-slot** run at **Main Gate**.
3. As both `requester_1` and `requester_2`: choose **PINGR / Request pickup**, pick **Main Gate** and `runner_1`, enter distinct synthetic labels (e.g., `PKG-DEMO1` and `PKG-DEMO2`), check both prepaid + authorized boxes, and submit simultaneously.
   - Expect **one `201 HELD`** reservation and **one `409 FULL`** warning.
4. Return to **Your runs** as `runner_1`, accept the held request (even at 0 free slots), open the parcel, exchange plain-text chat messages, and check **Notices**.
5. Lock intake, confirm authorized collection, then issue the **6-digit handover code** from the winning requester's screen and verify it as `runner_1`. Refresh both profiles to confirm **COMPLETED** history.
6. Optionally test open requests (omitting the runner), skip, cancellation, and filing a dispute (which freezes actions/chat until resolved in Django admin).

See [backend/docs/demo.md](backend/docs/demo.md) and [frontend/README.md](frontend/README.md#rehearsal) for extended walkthroughs.

---

## 11. API Documentation

Base path: **`/api/v1`** (same origin, no trailing slashes). Full schemas, error codes, and JSON examples live in [backend/CONTRACT.md](backend/CONTRACT.md) (synced identically to [frontend/CONTRACT.md](frontend/CONTRACT.md)).

### Transport & Envelope Rules

- **Auth & CSRF:** Call `GET /api/v1/auth/session` first (including anonymously). Send the returned `csrfToken` in `X-CSRFToken` on every `POST` (including login). Credentials (cookies) are required on every fetch.
- **Idempotency:** Send a UUID `Idempotency-Key` header on every non-auth `POST`. Reusing the same key with a different JSON body returns `409 KEY_REUSED`. Successful effects persist for 24 hours and re-authorize on every replay.
- **Success envelope:** `{"data": ..., "serverTime": "2026-12-28T12:00:00Z"}` (`200` for reads/actions, `201` for creations).
- **Error envelope:** `{"error": {"code": "...", "message": "...", "fields": {}}, "serverTime": "..."}`.
- **Caching & format:** `Cache-Control: no-store`, UTC ISO 8601 `Z` timestamps, camelCase keys, strict JSON (unknown fields and duplicate keys rejected). Lists cap at 100 newest; cursor pages return 30 newest with an opaque `next` cursor.

### All 25 Contracted API Operations

| Group | Method & Path | Purpose & Key Rules |
| :--- | :--- | :--- |
| **Health** | `GET /health` | Public DB readiness probe (`{ok: true}` or `503`) |
| **Auth** | `GET /auth/session` | Public session bootstrap; returns `{user, csrfToken}` |
| | `POST /auth/login` | Seeded demo student login; rotates CSRF & session |
| | `POST /auth/logout` | Revokes session and rotates CSRF |
| **Locations** | `GET /locations` | Up to 100 enabled locations with live `openRuns` and `openSlots` |
| **Runs** | `GET /runs?locationId=UUID` | Open, unexpired, available runs (excluding caller's own) |
| | `GET /runs/mine` | Caller's current and recent runs |
| | `POST /runs` (`201`) | Create run (`capacity`: 1–5, `durationMinutes`: 5, 10, or 15) |
| | `GET /runs/{r}/candidates` | Owner-only candidate preview (own holds first, then open quests) |
| | `POST /runs/{r}/lock` | Owner closes intake and releases ordinary holds |
| | `POST /runs/{r}/abort` | Owner releases uncollected work; preserves `COLLECTED` custody |
| **Quests** | `POST /quests` (`201`) | Create quest (`prepaid: true`, `authorized: true`, `PKG-...`); `runId` creates `HELD` |
| | `GET /quests/mine?as=requester\|runner` | Caller's requested or linked quests |
| | `GET /quests/{q}` | Participant-only detail (`parcelRef`, `canChat`) |
| | `POST /quests/{q}/accept` | Atomic acceptance (`runId`, `expectedStatus`: `HELD` or `PENDING`) |
| | `POST /quests/{q}/skip` | Dismiss candidate for this run; releases own hold if held |
| | `POST /quests/{q}/cancel` | Requester cancels before collection |
| **Custody** | `POST /quests/{q}/collect` | Assigned runner confirms authorized pickup (`assignmentId`, `authorized: true`) |
| | `POST /quests/{q}/code` | Requester issues 6-digit receipt code after collection (never replayed) |
| | `POST /quests/{q}/verify` | Runner verifies 6-digit code (`assignmentId`, `code`); completes handover |
| **Comms** | `GET /quests/{q}/messages` | Assignment-scoped message page (`?assignmentId=UUID&before=cursor`) |
| | `POST /quests/{q}/messages` (`201`) | Send plain-text message (`1–300` chars; unsafe content rejected) |
| | `GET /notifications` | Own inbox page (`?before=cursor`) |
| | `POST /notifications/{n}/read` | Recipient marks notice read |
| **Reports** | `POST /quests/{q}/report` (`201`) | File dispute (`UNRESPONSIVE`, `UNSAFE`, `WRONG_PARCEL`); freezes quest |

### Key Error Codes

`400 INVALID` &middot; `401 LOGIN_REQUIRED` &middot; `403 CSRF` / `FORBIDDEN` / `SELF` &middot; `404 NOT_FOUND` &middot; `409 FULL` / `TAKEN` / `DUPLICATE` / `RUN_EXISTS` / `CLOSED` / `INVALID_STATE` / `KEY_REUSED` / `CODE_ALREADY_ISSUED` / `CODE_INVALID` / `ON_HOLD` &middot; `410 EXPIRED` / `CODE_EXPIRED` &middot; `429 LIMITED` (`Retry-After`) &middot; `503 UNAVAILABLE`

---

## 12. Security and Edge-Case Handling

Every highlight below is implemented in [backend/core/](backend/core/) and [backend/comms/](backend/comms/) and documented in [backend/DECISIONS.md](backend/DECISIONS.md):

1. **PostgreSQL transactions and row-level locking** &mdash; Two students racing for the last slot on a `capacity=1` run hit `lock_workflow` in strict ascending UUID order (`Run → Quest → Assignment → Handover`). Exactly one wins `201 HELD`; the other receives `409 FULL` with no orphaned row.
2. **Idempotency keys for safe mutation retries** &mdash; A network timeout after tapping *Accept* or *Send* retries with the same `Idempotency-Key` UUID. The server hashes canonical JSON with HMAC-SHA256, returns the committed resource without double-writing, and rejects altered bodies under the same key with `409 KEY_REUSED`.
3. **Server-authoritative expiry and capacity** &mdash; Client clocks are used for countdown display only (`serverTime` offset). Equality (`now >= expires_at`) is expired. Both request-time reads/writes and the scheduled `reconcile_expiry` job enforce deadlines under locks.
4. **Session authentication and CSRF protection** &mdash; HTTP-only, `SameSite=Lax` session cookies (plus `Secure` and HSTS when `DEBUG=false`). CSRF is bootstrapped anonymously, enforced on every `POST`, rotated on login/logout, and same-user re-login explicitly cycles the session key.
5. **Object-level authorization** &mdash; A third student (`stranger`) attempting to read a parcel, message thread, notice, or retry a released runner's acceptance receives `404 NOT_FOUND` (no existence oracle). No endpoint accepts client-supplied `role` or `actorId` fields.
6. **Transactional notification persistence** &mdash; Core transitions record audit events and call `comms.services.notify` inside the same database transaction. An injected notice-insert failure rolls back the entire state change so inboxes and state never drift apart.
7. **HMAC-protected single-use receipt codes** &mdash; The 6-digit code is never stored in plaintext, never logged, and never redisclosed on replay (`409 CODE_ALREADY_ISSUED`). Digests are HMAC-SHA256 over `(assignment.id, generation, code)` keyed by `HANDOVER_SECRET`, checked with `hmac.compare_digest`, cleared on use, and wiped immediately by PostgreSQL triggers (`core_invalidate_handover`) if `on_hold`, `run_id`, `requester_id`, or custody links change.
8. **Rate limiting and replay protection** &mdash; PostgreSQL-backed rolling windows throttle logins (5 attempts/60s per peer IP + username digest), `ask` and `ping` creations (5/60s per account), chat sends (20/60s per account across sessions), dispute reports (3/hour per account), handover reissue (30s cooldown), and verification failures (5 mismatches &rarr; 10-minute `429 LIMITED` block). Failed `verify` retries commit and replay their recorded denial without burning extra attempts.
9. **Assignment-scoped conversation isolation** &mdash; Every chat thread is pinned to a specific `assignmentId`. After cancellation, expiry, abort, or reassignment, the replacement runner gets a blank thread and both prior participants lose read/send access (including on old retry keys). Messages also block obvious numeric codes, phone numbers, emails, URLs, HTML tags, and invisible Unicode formatting characters (`NFKC` normalized).
10. **Audited administrative interventions** &mdash; No public admin override API exists. Staff actions run solely in Django admin with explicit permissions (`core.resolve_report`, `core.deactivate_student`), mandatory reasons, and non-sensitive evidence references. Resolving a report records operator, timestamp, outcome, and a `STAFF_RESOLVED` event; completed history is immutable.
11. **Preservation of collected parcels after run termination** &mdash; When a run expires or is aborted, `PENDING`/`HELD` and uncollected `ACCEPTED` requests release cleanly back to `PENDING` or `EXPIRED`. Any parcel already marked `COLLECTED` remains linked to its runner and requester so custody, chat, and handover code verification can finish safely.

**Safe logging:** `config.logging.SafeRequestFormatter` strips request bodies, query strings, cookies, tokens, and SQL parameter values from Django request/server/security/database logs.

---

## 13. Testing and Verification

> **Scope note:** All results below reflect **local and repository CI verification**, **not** live hosted production verification. No synthetic coverage percentages or latency benchmarks are claimed.

| Check | Verified Local Evidence | Command / Source |
| :--- | :--- | :--- |
| **Backend test suite** | **268 passed** (models, workflows, custody/handover, lifecycle, reports, races, hardening, comms, HTTP QA, contract, settings, frontend serving) | `python -X utf8 manage.py test` in `backend/` |
| **Frontend test suite** | **46 passed** (API client, polling/feed state, `Ask`, `QuestDetail`, `RunDetail`) | `npm test` in `frontend/` |
| **API contract integration** | **25 / 25** contracted operations integrated & byte-identical contract check | `python3.11 check_contract.py` |
| **Browser scenarios** | **5** end-to-end browser scenarios verified locally | Multi-profile pickup, conflict, chat/notices, custody/handover, cancellation/dispute |
| **Viewport checks** | **5** viewport sizes checked locally | Mobile-first responsive layout down to `320px` (no horizontal overflow) |
| **PostgreSQL migrations** | Passed (`makemigrations --check --dry-run` & `migrate --check`) | [.github/workflows/backend.yml](.github/workflows/backend.yml) |
| **TypeScript & ESLint** | Passed | `npm run typecheck && npm run lint` in `frontend/` |
| **OpenAPI validation** | Passed (`--validate --fail-on-warn`) | `python manage.py spectacular --validate --fail-on-warn --file /dev/null` |
| **Production frontend build** | Passed (`dist/index.html` + versioned `dist/assets/`) | `npm run build` in `frontend/` |
| **Local Gunicorn + WhiteNoise** | Passed locally (`DEBUG=false` single-origin serving) | `backend/build.sh` + `gunicorn config.wsgi:application` |

---

## 14. Deployment

The live demo at [https://pingo-0lue.onrender.com](https://pingo-0lue.onrender.com) runs as a single-origin **Render** web service (Python `3.11.16`, Gunicorn + WhiteNoise) connected to an external **Neon PostgreSQL** database over HTTPS. The repository includes the corresponding Render Blueprint at [render.yaml](render.yaml) (free web service, `autoDeployTrigger: "off"`, external PostgreSQL supplied separately). Full operational procedures live in [backend/DEPLOYMENT.md](backend/DEPLOYMENT.md).

### Release Stages

| Stage | Command |
| :--- | :--- |
| **Build** | `bash backend/build.sh` (builds frontend with `npm ci --include=dev --no-audit --no-fund && npm run build`, installs Python deps, runs `pip check`, `check --deploy`, and `collectstatic --noinput`) |
| **Prebuilt FE alternative** | Build `frontend/dist/` on a Node builder, transfer alongside `backend/`, then run `PINGO_PREBUILT_FRONTEND=1 bash backend/build.sh` |
| **Migration (once per release)** | From `backend/`: `python manage.py migrate --plan && python manage.py migrate --noinput && python manage.py migrate --check` |
| **Start** | `cd backend && gunicorn config.wsgi:application --bind 0.0.0.0:$PORT` |
| **Health probe** | `GET /api/v1/health` must return HTTP `200` and `data.ok=true` (HTTP `503` on DB failure) |

### Required Operational Jobs (Not Installed by the Blueprint)

- **Expiry reconciliation (every minute):** `cd backend && python manage.py reconcile_expiry` (optional `--batch-size 1..100`). Safe for overlap and retries.
- **Replay cleanup (periodic):** `cd backend && python manage.py purge_replays` removes expired 24-hour replay metadata in batches while skipping locked rows.
- **Optional authorized demo seeding:** Only with `DEMO_MODE=true` and independently generated `>= 16`-char `DEMO_*_PASSWORD` secrets: `python manage.py seed_demo --allow-production`. Keep seeding out of builds and startup.

### Staff Admin Actions (`/admin/`)

| Path | Required Permissions | Action |
| :--- | :--- | :--- |
| `/admin/core/report/?state=open` | `core.view_report`, `core.resolve_report` | Resolve one open report with mandatory reason (dismissal, verified non-collection cancel, documented return, or documented delivery) |
| `/admin/core/assignment/?overdue=yes` | `core.view_assignment` | Monitor unresolved collections >= 30 minutes old, including disputed work |
| `/admin/core/profile/` | `core.view_profile`, `core.deactivate_student` | Deactivate one student account with reason while preserving existing assignments |

> **Before treating any hosted instance as production:** verify live HTTPS redirects, exact `ALLOWED_HOSTS`/`CSRF_TRUSTED_ORIGINS`, two independent logins, secure cookies, logout revocation, admin assets, `503` health behavior on DB outage, backup/restore rehearsal (`pg_dump -Fc` / `pg_restore`), and keep Swagger docs disabled (`DEBUG=false`).

---

## 15. Limitations & Trade-offs

We are deliberate and transparent about what PINGO intentionally scopes out for this hackathon build:

- **Synthetic demonstration identities only** &mdash; Login uses seeded demo accounts gated behind `DEMO_MODE=true`. Real campus rollout requires institutional SSO/authentication, verified student identities, and institutional approval.
- **Authorized prepaid parcels only** &mdash; COD parcels and unverified third-party handovers are disallowed by both contract and database constraints.
- **No courier OTP collection** &mdash; The 6-digit in-app code verifies *student-to-student* physical receipt only. It must never be used to collect a parcel from a courier or to share carrier PINs/OTPs.
- **No live GPS tracking** &mdash; Runners and requesters coordinate via structured campus pickup points and timed availability runs rather than continuous location tracking.
- **Polling-based updates** &mdash; Activity updates poll every `5s` and open chat polls every `2s` (with `30s` backoff on errors). This avoids WebSocket operational overhead on single-dyno deployments at the cost of slight latency compared to push sockets.
- **No guaranteed background push notifications** &mdash; Notifications persist reliably in the in-app inbox, but closed tabs do not receive OS-level Web Push alerts.
- **Deferred PINGO Pulse features** &mdash; Any roadmap concepts around *PINGO Pulse* are **not implemented** in this codebase and are excluded from claims here.
- **Separate chat retention cleanup** &mdash; `purge_replays` removes expired replay metadata only; automated 24-hour demo chat purging requires a separate scheduled process.
- **Shared-proxy login throttling** &mdash; Login windows key on immediate peer IP + username digest (ignoring spoofable forwarded headers), so deployments behind shared NAT/proxies should confirm trusted client-IP handling before larger trials.

---

## 16. AI Coding Tool Disclosure

PINGO is a **human-designed, human-architected, and human-directed** project.

- **Product & Visual Design (100% Human):** The problem framing, user flows, retro arcade black-and-yellow visual language, and complete Figma prototype were handcrafted manually by the team.
- **Architecture & Engineering Decisions (100% Human):** System architecture, database invariants, lock ordering, API contract design (`CONTRACT.md`), custody/handover security rules, error taxonomy, and integration trade-offs were conceived, debated, and decided by the team.
- **How AI Was Used:** The team used **OpenAI Codex** (and **ChatGPT** for reference/support during development) as an orchestrated coding instrument &mdash; translating human-authored specifications and decisions into implementation code, tests, debugging iterations, integration wiring, and documentation drafts. Every change was directed, reviewed, tested, and verified against the contract and PostgreSQL suite by the team. AI did not make product or architectural decisions or take ownership of the project.

---

## 17. Team Contributions

Contributions grounded in the repository's commit and pull request history:

| Team Member | GitHub | Key Contributions |
| :--- | :--- | :--- |
| **Karthikk Sabari** | `@karthikksabari` | Backend foundation, auth & PostgreSQL schema; transactional locking & idempotency; Ask/Ping/Add workflows & capacity enforcement; HMAC handover custody; lifecycle/expiry/cancellation; dispute reporting & audited admin resolution; security hardening, CI (`backend.yml`), single-origin integration & Render blueprint; documentation consolidation |
| **Jia Handa** | `@JiaHanda` | Communications app (`backend/comms`): assignment-scoped messaging, cursor pagination, persistent notifications inbox, unsafe text filtering, core interface integration, and HTTP/DB lifecycle QA suites |
| **Adrika Jaiswal** | `@AdrikaJaiswal` | Original retro arcade frontend design, contract-oriented React + TypeScript frontend baseline (`frontend/src/`), API client, session/location/polling state, and frontend test suite |
| **Akshit Jain** | `@AkshitJain2007` |  Pixel-art SVG assets (`frontend/src/assets/`), initial frontend implementation, screens, responsive layout, and Pingr quest persistence work |

---

<div align="center">

<sub><strong>PINGO</strong> &middot; Lambda Hackathon, IIT Hyderabad &middot; <a href="LICENSE">MIT License</a></sub><br />
<sub><code>------- END OF TRANSMISSION -------</code></sub>

</div>

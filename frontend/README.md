# PINGO frontend

React 19, TypeScript and Vite use one Django origin. [CONTRACT.md](CONTRACT.md) is the frozen copy of [backend/CONTRACT.md](../backend/CONTRACT.md). The application uses the 25 real operations. Test fixtures live under `src/test` only.

## Local start

For a new environment, follow [backend setup](../backend/CURRENT_STATE.md#setup-and-startup) once. In this configured checkout, run each command in its own terminal from the repository root.

```sh
backend/.venv/bin/python backend/manage.py runserver 127.0.0.1:8000
```

```sh
cd frontend
npm ci
npm run dev
```

Open [PINGO](http://localhost:5173) in separate browser profiles for each demo student. Skip `npm ci` on subsequent starts with an unchanged lockfile. The existing Node 25.2.1 installation runs all checks, though Vitest warns about its engine range. For a new build environment use a compatible Node 24 release.

Vite forwards `/api` to `http://127.0.0.1:8000` without rewriting the path, Host or Origin. Set `PINGO_DEV_API` only when using another trusted local Django port. Browser requests always use relative URLs and include cookies. Use localhost in development or HTTPS for a hosted demo.

## Rehearsal

1. Pick **PICKR / Collect for others** and open a one-slot run at Main Gate.
2. In two independent profiles, choose **PINGR / Request pickup**, Main Gate and the same runner. Choose a size, enter distinct synthetic labels such as `PKG-DEMO1` and `PKG-DEMO2` and confirm both pickup conditions. Submit together. Expect one temporary hold and one full-run warning. Omitting the runner makes an open request.
3. Return to **Your runs** and add the held request, even at zero free slots. Open the parcel, exchange plain-text messages and check **Notices**. Lock intake, confirm physical collection and use the requester’s in-person handover screen. Only the assigned runner enters the six digits. Check both histories after refresh.
4. Try a separate open request, skip, cancellation and report. A dispute pauses actions and chat. Staff resolution stays in Django admin. Never use real parcel details or courier credentials.

## Integration details

- `src/api` validates response envelopes and route data. Session bootstrap runs first. Every POST uses the in-memory CSRF token. Login and logout rotate it and bypass write tracking.
- Identical pending writes share a request. An uncertain retry with the same user, intent, path and body reuses the key in the current tab. After a reload, check existing parcels or runs before retrying. Keys and credentials are never saved in browser storage.
- `src/state` owns authentication, locations, navigation, server time and polling. The tab stores only an onboarding flag. Paths contain screen names and optional UUIDs. Sign-out and session expiry clear private views.
- Visible activity polls every five seconds and chat every two. Focus and mutations refresh data. Offline mutations are blocked. The server owns deadlines, capacity and custody. Cursor pages merge by UUID, with oldest messages first.
- The requester explicitly issues a handover code. It leaves the screen on expiry, reassignment, review, completion or exit. The display preserves leading zeros. Follow the server’s cooldown and retry instructions.
- `src/assets` contains the original onboarding and role vectors from Akshit’s frontend. DotGothic16 and Pixelify Sans are locally hosted Latin WOFF2 subsets from Fontsource. The licenses accompany the files.

## Verification and release

From `frontend/`, run `npm run typecheck`, `npm run lint`, `npm test` and `npm run build`. Run `python3 check_contract.py` from the repository root. The production build emits `dist/index.html` and versioned files under `dist/assets/`. Django and WhiteNoise serve the bundle and API together. See [release commands](../backend/DEPLOYMENT.md#release-commands) and [Phase 6 evidence](../PHASE_6_HANDOFF.md).

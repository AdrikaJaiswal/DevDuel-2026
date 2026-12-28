# First work session

For an existing checkout, start with [CURRENT_STATE.md](CURRENT_STATE.md) and [TEAMMATE_HANDOFF.md](TEAMMATE_HANDOFF.md). The initial prompts below describe the original build order. Deployment is still pending.

Unpack into a temporary folder. Compare against the actual checkout. Merge any existing AGENTS.md and respect actual frontend directory casing. Preserve existing work. If paths change, update check_contract.py and references together. Commit the baseline on a fresh branch. Share CONTRACT.md immediately.

## Karthikk → Codex

Read AGENTS.md and the three backend design files. Inspect the existing frontend and Git state. Work only on foundation and core. First deliver a runnable Python 3.11 Django project with locked dependencies, PostgreSQL settings, .env.example, migrations, seeded synthetic students, staff separation, CSRF-protected session login and logout, health, locations, comms app skeleton and interfaces in Bible §7. Document local startup. Verify in two sessions. Stop at a clean shared commit for the comms branch before further schema changes. Report any missing hosting access. Never overwrite the frontend or commit credentials.

Next implement the open-request vertical slice and targeted holds. Use the contract unchanged. Write independent PostgreSQL race tests before calling capacity complete. Add expiry reconciliation, replay, privacy, code verification and audited staff resolution. Verify on staging. List any endpoint still stubbed. Do not mark started work as done.

## Teammate → coding assistant

Read AGENTS.md and Bible §7. Only edit backend/comms, backend/qa and backend/docs/demo.md. Confirm the shared foundation exists. If absent, prepare synthetic fixtures and manual test scripts only. Build messages, notices, pagination and read acknowledgements per CONTRACT.md. Use shared helpers. Write tests for outsider, reassignment, blocked chat, repeated send and private notices. Do not edit core, settings, URL root, dependencies or contracts. Report missing interfaces to Karthikk. Include commands and actual test results in PR.

## Antigravity or Gemini → independent reviewer

Read only. Compare actual diff with contract and Bible. Trace two simultaneous claims, stale holds, cancellation racing collection, old chat after requeue, CSRF and failed verification persistence. Return at most five release blockers with exact file, reproduction, expected result and smallest corrective test. Do not modify files or access secrets.

## Copilot → small scoped tasks

Use inline help for one serializer, fixture or test at a time. Review suggestions manually. Disable autonomous changes where Codex is writing. Use separate branches and working directories for simultaneous writers. No tool needs an API key for Pingo itself.

## When changing accounts

Save files, inspect git diff and git status, commit only reviewed changes, record next action in CURRENT_STATE.md. Sign in to your own eligible account, reopen the same checkout and start with AGENTS.md. Never depend on previous chat history. Keep GitHub authentication separate.

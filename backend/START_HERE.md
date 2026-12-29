# PINGO backend entry point

Read [AGENTS.md](../AGENTS.md) and [CURRENT_STATE.md](CURRENT_STATE.md) first. Inspect the working tree before editing. All 25 operations are integrated locally, including assignment chat and private notifications from PR #7. Deployment is pending.

- **Frontend** — Follow [setup](CURRENT_STATE.md#setup-and-startup) with a dedicated local database. Use the [same-origin proxy and pickup example](CURRENT_STATE.md#frontend-integration) in separate browser profiles. The repeatable seed creates students and locations only. For a scenario that leaves development rows untouched, run `.venv/bin/python manage.py test tests.test_workflow_http tests.test_report_http` in `backend/` against disposable PostgreSQL.
- **Karthikk** — Rehearse the [integrated flow](CURRENT_STATE.md#chat-and-inbox) with the frontend team. Check real notification persistence and the [release requirements](DEPLOYMENT.md) in each target environment.

## Teammate → coding assistant

Read AGENTS.md and Bible §7. Maintain backend/comms, backend/qa and backend/docs/demo.md. Keep the [integrated interfaces](TEAMMATE_HANDOFF.md) compatible. Use `manage.py test comms qa.test_comms_http` for focused coverage. Report integration issues to Karthikk.

## Antigravity or Gemini → independent reviewer

Read only. Compare actual diff with contract and Bible. Trace two simultaneous claims, stale holds, cancellation racing collection, old chat after requeue, CSRF and failed verification persistence. Return at most five release blockers with exact file, reproduction, expected result and smallest corrective test. Do not modify files or access secrets.

## Copilot → small scoped tasks

Use inline help for one serializer, fixture or test at a time. Review suggestions manually. Disable autonomous changes where Codex is writing. Use separate branches and working directories for simultaneous writers. No tool needs an API key for Pingo itself.

## When changing accounts

Save files, inspect git diff and git status, commit only reviewed changes, record next action in CURRENT_STATE.md. Sign in to your own eligible account, reopen the same checkout and start with AGENTS.md. Never depend on previous chat history. Keep GitHub authentication separate.

# Changelog

## 0.1.0-preview.5

- Add parent-controlled exact ToolDefinition approvals with default deny.
- Bind approvals to in-memory definition identity; revoke on Host restart and every tools/change.
- Expose current tool catalog names/descriptions to the authenticated parent policy UI.
- Add child-safety response guidance and explicit text safety-help bypass for time budgets.
- Keep safety guidance distinct from content moderation; no automated output classifier is claimed.
- Explicitly keep Harness-reserved run_code / PTC disabled in preview.5; agent-scoped dynamic tools remain default-deny.
- Add tests for exact identity, catalog changes, unknown tools, safety bypass and parent approval flow.

## 0.1.0-preview.4

- Persist parent authentication throttling across restarts and share with CLI.
- Add atomic inter-process writer lock and policy revision conflict checks.
- Migrate policy to v3 with bounded scenario toggles and injection-resistant prompt guidance (not a hard guarantee).
- Add tool-policy overview and static safety help independent of model budget.
- Expand security regression tests; all tools remain denied.

## 0.1.0-preview.3

- Migrate policy schema to v2; add age band, goal and teaching style.
- Add optional daily time window and model-active-minute admission limit.
- Record daily aggregate model stream and denial statistics locally.
- Keep all tools denied until real-host execution paths are validated.
- Reject new model steps when configuration is missing or invalid.
- Document preview limitations; add migration, accounting and pre-step mock tests.

## 0.1.0-preview.2

- Add native sidebar panel and parent policy form.
- Require parent password on every policy write through same-origin Host HTTP route.
- Add per-process authentication throttling and redacted read-only status.
- Keep trusted terminal setup and default-deny tool policy.
- Add HTTP and client registration mock tests; real Host validation pending.

## 0.1.0-preview.1

- Initialize DSH bundle and plugin entry.
- Add conservative learning policy and system prompt section.
- Deny all Host tool executions in the experimental protected profile.
- Add local parent password CLI and policy persistence.
- Add unit tests and cross-platform CI.
- Document limitations and P0 acceptance requirements.

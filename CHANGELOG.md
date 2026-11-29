# Changelog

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

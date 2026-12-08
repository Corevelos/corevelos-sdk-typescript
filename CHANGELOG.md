# Changelog

## 1.1.0 (2026-12-08)

- Added automatic jittered exponential backoff and `Retry-After` handling on transient `429`/`503` responses in `CorevelosClient`, plus automatic `Idempotency-Key` generation on `Sandbox.create`.
- Added parallel-fleet and metadata operations: `Sandbox.bulkKill`, `Sandbox.getQuotaSummary`, `Sandbox.listGroups`, shared `CorevelosClient` reuse, and 200-row listing pagination.
- Added multi-tenant sandbox primitives: `idleTimeoutSeconds`, `pausedTtlSeconds`, `createPreviewToken`, `getPreviewUrl(port, { signed: true })`, `createScopedToken`, `files.watch()` SSE streaming, and the `Tenants` resource client (`list`, `upsertQuota`, `getUsage`, `unpause`, `deleteQuota`).
- Added runtime v0.9.0 contract fields: post-restore `cpu`/`memory`, `maxCpu`/`maxMemory`, `lifecycle` hooks, `injectGuestAgent`, `errorReason`, snapshot `ttlSeconds`/`expiresAt`, and live volume attach schemas.

## 1.0.0 (2026-12-06)

Initial release with Sandbox, E2B facade, Hosting, Schedules, Webhooks, Templates, Volumes, Snapshots, Billing, and Workspaces surfaces.

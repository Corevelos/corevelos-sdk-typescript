# Changelog

## 1.10.0 (2026-12-27)

### Added

- `Sandbox.getSshAudit(signal?)` calling `GET /api/v1/sandboxes/{sandboxId}/ssh-audit`, plus `SshAccessAuditSchema` / `SshAuthEventSchema` and exported `SshAccessAudit` / `SshAuthEvent` types (active sessions, accepted/failed counts, recent auth events, log availability, alert threshold/triggered, checkedAt).
- Bundled `corevelos-ssh` Agent Skill (14 skills / 27 files).

### Changed

- SSH contract is direct-WebSocket-only: removed `SshGatewayEndpointSchema` and legacy `gateway` fields from token/key list responses; docs clarify API-provided username (`root` OSS / non-root `corevelos` managed cloud), account `.ssh/authorized_keys`, optional per-sandbox `hostKey` pinning, session-terminating revocation, expiry-only-blocks-new-logins, and paused 409 semantics.
- Bumped default `X-Corevelos-Client` / `User-Agent` tag to `corevelos-sdk-ts/1.10.0`.

## 1.9.1 (2026-12-26)

### Added

- `createSshToken()` / `addSshKey()` responses now preserve the optional `hostKey` (per-sandbox SSH host public key returned on first grant; pin it in `known_hosts` when connecting).
- Bumped default `X-Corevelos-Client` / `User-Agent` header to `corevelos-sdk-ts/1.9.1`.


## 1.9.0 (2026-12-26)

### Added

- Added `Sandbox.resize(options, signal)` for live CPU/memory scale-up on a running sandbox via `POST /api/v1/sandboxes/{sandboxId}/resize`, with `ResizeSandboxBodySchema` / `ResizeSandboxResponseSchema` and the exported `ResizeSandboxBody`, `SandboxResizeOptions`, and `ResizeSandboxResponse` types. `cpu` is in millicores (1000–64000, 1000 step) and `memory` is in MiB (128–262144, 128 step); at least one target is required and omitted dimensions are preserved. Added mock-HTTP tests and a README example.

### Changed

- Bumped default `X-Corevelos-Client` / `User-Agent` header to `corevelos-sdk-ts/1.9.0`.

## 1.8.0 (2026-12-26)

- Updated SSH access contracts and `Sandbox` SSH methods for direct SSH over WebSocket to guest `sshd` through CubeProxy: `createSshToken` returns a one-time OpenSSH `privateKey` plus `host`, `port`, `username`, `proxyCommand`, and `command` (no bearer `token`); `createSshKey` returns `proxyCommand` and `command`; list responses include optional `sshAccess` (`domain`, `wsPort`, `publicPort`, `username`, `proxyCommand`) while keeping the legacy optional `gateway`.
- Added `Sandbox.getPreviewUrls()` as an alias for `getPreviewInfo()`.
- Bumped default `X-Corevelos-Client` / `User-Agent` header to `corevelos-sdk-ts/1.8.0`.

## 1.7.0 (2026-12-26)

- Added the Cloud CI runners client `Ci` (`/api/v1/ci`): `overview`, `jobs`, `job`, `logs`, `publicSettings`, `updatePublicSettings`, `connectGithub`, and `disconnectGithub`, plus the CI contract schemas and types (`CiOverview`, `CiJob`, `CiJobDetail`, `CiJobLogsResponse`, `CiPublicState`, and related schemas).
- CI reads accept a project-bound `cv_` API key or an interactive session; connecting/disconnecting the GitHub App and updating public-repository safety settings require an interactive workspace owner/administrator session (API-key calls receive 403).
- Bumped default `X-Corevelos-Client` / `User-Agent` header to `corevelos-sdk-ts/1.7.0`.

## 1.6.0 (2026-12-26)

- Added `Sandbox.createSshToken`, `listSshTokens`, `revokeSshToken`, `revokeAllSshTokens`, `createSshKey`, `listSshKeys`, `revokeSshKey`, and `revokeAllSshKeys` with customer-facing SSH token/key contract schemas and README examples.
- Bumped default `X-Corevelos-Client` / `User-Agent` header to `corevelos-sdk-ts/1.6.0`.

## 1.5.0 (2026-12-21)

- Added `Hosting.previews`, `Hosting.bind`, `Hosting.unbind`, `Hosting.createClient`, `Hosting.revokeClient`, `Hosting.dnsConnect`, `Hosting.githubConnect`, and `Hosting.disconnectGitHubInstallation`.
- Added `Sandbox.getAiGateway` and `Sandbox.setAiGateway` for desktop Auto Managed AI Gateway / BYOK toggling.
- Updated bundled Agent Skills to all 13 canonical skills (26 files), adding `corevelos-desktop`, `corevelos-byoc`, and the `corevelos-hosting` Deploy from GitHub runbook (`references/github-deploy-workflow.md`), and fixing the network policy `inject` schema docs.
- Bumped default `X-Corevelos-Client` / `User-Agent` header to `corevelos-sdk-ts/1.5.0`.

## 1.4.0 (2026-12-19)

- Added `Byoc` client and customer-facing BYOC wire contract schemas covering Self-Serve BYOC Nodes (`/api/v1/byoc`): workspace summary & eligibility, flat-monthly USD pricing previews, billing settings, one-time enrollment tokens, node inventory & lifecycle (`updateNode`, `rotateNodeCredential`, `disconnectNode`, `removeNode`, `listNodeTemplates`), monthly per-node USD invoices, and reverse-tunneled BYOC sandboxes (`listSandboxes`, `createSandbox`, `getSandbox`, `runCommand`, `readFile`, `writeFile`, `pauseSandbox`, `resumeSandbox`, `killSandbox`).
- Bumped default `X-Corevelos-Client` / `User-Agent` header to `corevelos-sdk-ts/1.4.0`.

## 1.3.1 (2026-12-16)

- Send `X-Corevelos-Client: corevelos-sdk-ts/1.3.1` and `User-Agent` headers on all API requests (`request`, `stream`, `requestBytes`, `uploadBytes`) with optional `clientTag` override on `CorevelosClientOptions`.

## 1.3.0 (2026-12-14)

- Added `Databases` client covering all 26 Managed PostgreSQL 17 endpoints (lifecycle, credentials/rotation, auto-pause/archive, CoW & PITR branching, backups/restore, extensions, Database Studio SQL/tables/rows, metrics, and logs) plus strict IP CIDR validation and `CURATED_POSTGRES_EXTENSIONS`.
- Expanded `Hosting` client (`get`, `delete`, `resize`, `resolveImage`, `catalog`, `deployCatalogApp`, `readPublicGitHubRepo`, `suggestPort`, custom domains, registries) and exported `RootfsSizeSchema`, `parseRootfsSizeMib`, `formatRootfsSizeMib`, and `TemplateBuildCapabilities`.
- Fixed `Schedules` silently dropping `cpu`, `memory`, `rootfsSize`, `backend`, `idleTimeoutSeconds`, `pausedTtlSeconds`, `projectId`, `restartPolicy`, `livenessProbe`, and `autoPauseMemory`.
- Added `'database_backup'` to `BillingResourceType` and updated bundled Agent Skills to all 11 canonical skills (including `corevelos-databases`).

## 1.2.0 (2026-12-12)

- Added optional `rootfsSize` parameter to `Sandbox.create(...)` (scale-up writable rootfs size in `512Mi` Kubernetes-quantity multiples up to `1Pi`, e.g. `"4Gi"`, `"20Gi"`).
- Bundled the 10 canonical Corevelos Agent Skills (`agentskills.io`) inside `skills/` for version-pinned skill extractors, alongside standalone (`npx skills add Corevelos/skills`), CLI (`corevelos skills install`), and MCP (`SEP-2640`) channels.

## 1.1.0 (2026-12-08)

- Added automatic jittered exponential backoff and `Retry-After` handling on transient `429`/`503` responses in `CorevelosClient`, plus automatic `Idempotency-Key` generation on `Sandbox.create`.
- Added parallel-fleet and metadata operations: `Sandbox.bulkKill`, `Sandbox.getQuotaSummary`, `Sandbox.listGroups`, shared `CorevelosClient` reuse, and 200-row listing pagination.
- Added multi-tenant sandbox primitives: `idleTimeoutSeconds`, `pausedTtlSeconds`, `createPreviewToken`, `getPreviewUrl(port, { signed: true })`, `createScopedToken`, `files.watch()` SSE streaming, and the `Tenants` resource client (`list`, `upsertQuota`, `getUsage`, `unpause`, `deleteQuota`).
- Added runtime v0.9.0 contract fields: post-restore `cpu`/`memory`, `maxCpu`/`maxMemory`, `lifecycle` hooks, `injectGuestAgent`, `errorReason`, snapshot `ttlSeconds`/`expiresAt`, and live volume attach schemas.

## 1.0.0 (2026-12-06)

Initial release with Sandbox, E2B facade, Hosting, Schedules, Webhooks, Templates, Volumes, Snapshots, Billing, and Workspaces surfaces.

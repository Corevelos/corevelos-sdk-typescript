# Corevelos TypeScript SDK (`corevelos`)

Official TypeScript / Node.js SDK for the Corevelos public API — hardware-isolated MicroVM sandboxes for parallel AI agent evals, RL rollouts, and multi-tenant workspaces.

```bash
npm install corevelos
```

Set `COREVELOS_API_KEY` in your environment. The default API origin is `https://api.corevelos.com`.
Pass `apiBaseUrl` or set `COREVELOS_API_URL` to target another trusted HTTPS deployment.

## Quick start

```ts
import { Sandbox } from 'corevelos'

const sandbox = await Sandbox.create({ metadata: { env: 'dev' } })
try {
  const result = await sandbox.commands.run('echo hello')
  console.log(result.stdout)
} finally {
  await sandbox.kill()
}
```

## Parallel agent evals & bulk cleanup

Share one `CorevelosClient` across parallel rollouts. Safe/idempotent requests (including `Sandbox.create`, which sends an `Idempotency-Key` automatically) retry transient `429`/`503` responses using `Retry-After` backoff:

```ts
import { CorevelosClient, Sandbox } from 'corevelos'

const client = new CorevelosClient()
const runId = 'eval-2026-01'

const results = await Promise.allSettled(
  tasks.map(async (task) => {
    const sb = await Sandbox.create({
      client,
      timeoutSeconds: 600,
      metadata: { run_id: runId, task_id: task.id },
    })
    try {
      return await sb.commands.run(task.cmd)
    } finally {
      await sb.kill()
    }
  }),
)

// Safety-net bulk cleanup for any stragglers
await Sandbox.bulkKill({ client, metadata: { run_id: runId } })
```

## Multi-tenant workspaces (auto-pause, private preview URLs, scoped tokens, tenant caps)

```ts
import { CorevelosClient, Sandbox, Tenants } from 'corevelos'

const client = new CorevelosClient()
const tenants = new Tenants(client)

await tenants.upsertQuota(projectId, 'usr_42', {
  maxRunningSandboxes: 2,
  spendCapMicros: 5_000_000, // $5.00/mo
})

const sb = await Sandbox.create({
  client,
  projectId,
  exposure: 'restricted',
  autoPause: true,
  autoResume: true,
  idleTimeoutSeconds: 600,
  pausedTtlSeconds: 7 * 86_400,
  metadata: { tenant_id: 'usr_42' },
})

const previewUrl = await sb.getPreviewUrl(3000, { signed: true, ttlSeconds: 900 })
const browserToken = await sb.createScopedToken({
  scopes: ['exec', 'pty', 'files', 'ports'],
  allowedPorts: [3000],
  ttlSeconds: 900,
})
```

## Live CPU & memory resize

Scale a running sandbox's CPU and/or memory up in place. `cpu` is a whole-vCPU
target in millicores (1000–64000, 1000-millicore steps); `memory` is a MiB
target (128–262144, 128-MiB steps). At least one target is required and an
omitted dimension keeps its current allocation. Resize is scale-up only: a
paused, busy or capacity-exhausted sandbox answers `409`, over-ceiling targets
answer `400`, and a runtime without live resize answers `503`.

```ts
import { Sandbox } from 'corevelos'

const sandbox = await Sandbox.create({ template: 'corevelos-base' })
try {
  // Full resize: 4 vCPUs (4000 millicores) and 8192 MiB.
  const resized = await sandbox.resize({ cpu: 4000, memory: 8192 })
  console.log(resized.cpuCount, resized.memoryMB) // 4 8192

  // Partial resize keeps the other dimension unchanged.
  const biggerMemory = await sandbox.resize({ memory: 16384 })
  console.log(biggerMemory.cpuCount, biggerMemory.memoryMB)
} finally {
  await sandbox.kill()
}
```

`Sandbox.resize(options, signal)` returns `{ sandboxId, cpuCount, memoryMB }`.
The same method is available on the E2B facade and on `AsyncSandbox` in the
Python SDK.

## SSH access (direct SSH over WebSocket)

Requires a template with the SSH overlay — first-party `corevelos-docker`, `corevelos-opencode`, or `corevelos-codex-cli` (see the [SSH Access guide](https://github.com/Corevelos/Corevelos/blob/main/docs/ssh.md)).
SSH connects directly to the guest's `sshd` over WebSocket through CubeProxy
(`wss://8081-<sandboxId>.<domain>`). Direct WebSocket is the only SSH access
path: there is no shared raw-TCP gateway and no token-as-username login.

```ts
import { readFileSync, writeFileSync } from 'node:fs'

const sandbox = await Sandbox.create({ template: 'corevelos-docker' })

// Short-lived ephemeral key: privateKey is returned once and never again.
// Its public half is written to the guest account's .ssh/authorized_keys.
const token = await sandbox.createSshToken({ label: 'laptop', ttlSeconds: 3600 })
writeFileSync('/tmp/corevelos-docker-key', token.privateKey, { mode: 0o600 })
console.log(token.command) // corevelos sandbox ssh <sandboxId>
console.log(token.host, token.port, token.username) // 8081-<sandboxId>.<domain> 443 <username from API>
console.log(token.proxyCommand) // corevelos sandbox ssh-proxy <sandboxId>
console.log(token.hostKey) // ssh-ed25519 ... per-sandbox host key; pin it in known_hosts

// Long-lived access with your own OpenSSH key: the public key is written to
// the guest account's .ssh/authorized_keys; the private key stays on your machine.
const key = await sandbox.createSshKey({
  publicKey: readFileSync(`${process.env.HOME}/.ssh/id_ed25519.pub`, 'utf8').trim(),
  label: 'laptop',
})
console.log(key.command) // ssh -i <your-private-key> -o ProxyCommand='corevelos sandbox ssh-proxy <sandboxId>' <username>@<sandboxId>

const { items, sshAccess } = await sandbox.listSshKeys()
console.log(items.map((item) => item.fingerprint), sshAccess)

const audit = await sandbox.getSshAudit()
console.log(audit.activeSessions, audit.recent, audit.alert)

await sandbox.revokeSshToken(token.record.id)
await sandbox.revokeAllSshKeys()
```

The guest SSH account is the `username` returned by the API (and echoed in
`sshAccess`): `root` in OSS root mode, or the non-root `corevelos` account on
managed cloud. In non-root mode the account is provisioned in the guest on the
first grant with passwordless sudo, keys live in that account's
`.ssh/authorized_keys`, and root key login is disabled. The first grant on a
sandbox rotates a per-sandbox SSH host key and returns it as `hostKey`; pin it
in `known_hosts` (for example `StrictHostKeyChecking=yes`) instead of trusting
a template snapshot key.

Methods are `createSshToken`, `listSshTokens`, `revokeSshToken`,
`revokeAllSshTokens`, `createSshKey`, `listSshKeys`, `revokeSshKey`, and
`revokeAllSshKeys`, plus `getSshAudit` (GET `/ssh-audit`). The one-time
`privateKey` is returned only by `createSshToken`; list calls return metadata
plus the deployment's direct-WSS `sshAccess` details (`domain`, `wsPort`,
`publicPort`, `username`, `proxyCommand`) when enabled, and never a `gateway`
endpoint. Revoking a grant removes its keys from the guest account's
`authorized_keys` **and** terminates the sandbox's active guest `sshd`
sessions, ending both new and open SSH access; revoking while the sandbox is
paused returns `409` until it is resumed. Expiry (token TTL or an optional key
TTL) only blocks new logins and does not terminate an already-open session.
`getSshAudit` is read-only and returns active session counts, recent
accepted/failed login events, and the failed-login alert state
(`logAvailable: false` when the guest auth log cannot be read); it requires a
running sandbox and returns `409` while paused.

## Self-Serve BYOC Nodes

```ts
import { Byoc, CorevelosClient } from 'corevelos'

const client = new CorevelosClient()
const byoc = new Byoc(client)

const summary = await byoc.summary()
const preview = await byoc.pricingPreview({ vcpu: 8, ramGib: 32 })
const { items: nodes } = await byoc.listNodes()

const sb = await byoc.createSandbox({ nodeId: nodes[0]?.id, template: 'base' })
const out = await byoc.runCommand(sb.sandboxId, { command: 'uname -a' })
await byoc.writeFile(sb.sandboxId, '/workspace/hello.txt', 'hello byoc\n')
const file = await byoc.readFile(sb.sandboxId, '/workspace/hello.txt')
await byoc.killSandbox(sb.sandboxId)
```

## Cloud CI runners (GitHub Actions on microVMs)

Requires a deployment configured with the Corevelos CI GitHub App and a CI
runner template. Reads work with a project-bound `cv_` API key or an interactive
session; connecting/disconnecting GitHub and updating public-repository safety
settings require an interactive workspace owner/administrator session.

```ts
import { Ci, CorevelosClient } from 'corevelos'

const ci = new Ci(new CorevelosClient())

const overview = await ci.overview()
const jobs = await ci.jobs({ status: 'refused', repository: 'acme/app', limit: 10 })
const detail = await ci.job(jobs.jobs[0]!.jobId)
const logs = await ci.logs(detail.jobId)
const safety = await ci.publicSettings()

// Interactive owner/admin session only (API keys receive 403):
const install = await ci.connectGithub() // open install.url in a browser
await ci.updatePublicSettings({ allowPublicRepos: false, publicRepoUsers: ['octocat'] })
await ci.disconnectGithub(4201)
```

Methods are `overview`, `jobs` (status/repository/limit/offset filters), `job`,
`logs`, `publicSettings`, `updatePublicSettings`, `connectGithub`, and
`disconnectGithub`. CI contract schemas and types (`CiOverview`, `CiJob`,
`CiJobDetail`, `CiJobLogsResponse`, `CiPublicState`, ...) are exported from the
package root. The CLI exposes the same surface as `corevelos ci *` (plus
`corevelos ci doctor`) and can run one command in a disposable microVM with
`corevelos run`.

## Managed PostgreSQL 17 & App Hosting

```ts
import { CorevelosClient, Databases, Hosting } from 'corevelos'

const client = new CorevelosClient()
const dbs = new Databases(client)
const db = await dbs.create({ name: 'app-prod', cpuMilli: 1000, memoryMib: 2048, storageMib: 5120 })
const result = await dbs.runQuery(db.id, { sql: 'SELECT 1 AS ok', readOnly: true })
const branch = await dbs.branch(db.id, { name: 'staging' })

const hosting = new Hosting(client)
const catalog = await hosting.catalog()
```

## Agent Skills

Install the official Corevelos [Agent Skills](https://agentskills.io) for coding agents (Claude Code, Cursor, Codex, OpenCode, Windsurf, etc.):

```bash
npx skills add Corevelos/skills
```

Or install offline via the CLI (`corevelos skills install`) or connect to Hosted MCP (`https://api.corevelos.com/mcp`, supporting `SEP-2640` `skills/list` + `list_skills`/`get_skill` fallback). The 11 canonical skills (including `corevelos-databases`) are also bundled under `skills/` in this package for version-pinned skill extractors.

For local source builds, run `npm ci` and `npm test`.
Sandbox creation consumes account resources; delete disposable resources when finished.

## Corevelos Ecosystem

- [**Corevelos Control Plane (`Corevelos/Corevelos`)**](https://github.com/Corevelos/Corevelos) — Self-hostable Apache-2.0 REST API, web console, `/mcp`, App Hosting, and Managed PostgreSQL 17
- [**Corevelos Runtime (`Corevelos/Corevelos-runtime`)**](https://github.com/Corevelos/Corevelos-runtime) — Hardware-isolated Linux KVM / PVM MicroVM runtime
- [**corevelos-sdk-python**](https://github.com/Corevelos/corevelos-sdk-python) — Python SDK (`pip install corevelos`)
- [**corevelos-cli**](https://github.com/Corevelos/corevelos-cli) — Developer CLI (`npm install -g @corevelos/cli`)
- [**corevelos-mcp**](https://github.com/Corevelos/corevelos-mcp) — MCP server bridge (`npx -y @corevelos/mcp-server`)
- [**skills**](https://github.com/Corevelos/skills) — Portable Agent Skills (`agentskills.io`)
- **Cloud & Docs:** [corevelos.com](https://corevelos.com) · [CLI & SDK Docs](https://corevelos.com/docs/sdk-cli)

Apache-2.0. See [SECURITY.md](SECURITY.md) to report vulnerabilities privately.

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

## SSH access through the Corevelos gateway

Requires a deployment with the shared SSH gateway enabled and an SSH-ready template
(see the [SSH Access guide](https://github.com/Corevelos/Corevelos/blob/main/docs/ssh.md)).

```ts
import { readFileSync } from 'node:fs'

const sandbox = await Sandbox.create({ template: 'corevelos-ssh' })

// One-time plaintext token, used as the SSH username by the returned command.
const token = await sandbox.createSshToken({ label: 'laptop', ttlSeconds: 3600 })
console.log(token.command) // e.g. ssh -p 2222 cvssh_...@ssh.example.com

// Long-lived access with your own OpenSSH key. Username is the sandbox id.
await sandbox.createSshKey({
  publicKey: readFileSync(`${process.env.HOME}/.ssh/id_ed25519.pub`, 'utf8').trim(),
  label: 'laptop',
})
const { items, gateway } = await sandbox.listSshKeys()
console.log(items.map((item) => item.fingerprint), gateway)

await sandbox.revokeSshToken(token.record.id)
await sandbox.revokeAllSshKeys()
```

Methods are `createSshToken`, `listSshTokens`, `revokeSshToken`,
`revokeAllSshTokens`, `createSshKey`, `listSshKeys`, `revokeSshKey`, and
`revokeAllSshKeys`. Token plaintext is returned only by `createSshToken`; lists
return metadata (and the gateway endpoint when enabled).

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

# Corevelos TypeScript SDK (`@corevelos/sdk`)

Official TypeScript / Node.js SDK for the Corevelos public API — hardware-isolated MicroVM sandboxes for parallel AI agent evals, RL rollouts, and multi-tenant workspaces.

```bash
npm install @corevelos/sdk
```

Set `COREVELOS_API_KEY` in your environment. The default API origin is `https://api.corevelos.com`.
Pass `apiBaseUrl` or set `COREVELOS_API_URL` to target another trusted HTTPS deployment.

## Quick start

```ts
import { Sandbox } from '@corevelos/sdk'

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
import { CorevelosClient, Sandbox } from '@corevelos/sdk'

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
import { CorevelosClient, Sandbox, Tenants } from '@corevelos/sdk'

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

For local source builds, run `npm ci` and `npm test`.
Sandbox creation consumes account resources; delete disposable resources when finished.

Apache-2.0. See [SECURITY.md](SECURITY.md) to report vulnerabilities privately.

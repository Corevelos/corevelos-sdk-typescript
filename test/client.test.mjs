import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { test } from 'node:test'
import { z } from 'zod'
import { Billing, CorevelosClient, Hosting, Sandbox, Schedules, Tenants, getLimits } from '../dist/index.js'

test('creates and deletes against the public REST contract and refuses redirects', async () => {
  const calls = []
  const fixture = createServer((req, res) => {
    calls.push([req.method, req.url, req.headers.authorization])
    if (req.url === '/api/v1/sandboxes') {
      res.writeHead(201, { 'content-type': 'application/json' }).end(JSON.stringify({
        sandboxId: 'fixture-vm', template: 'template', state: 'running', metadata: {}, startedAt: '2026-01-01T00:00:00Z',
      }))
    } else if (req.url === '/api/v1/sandboxes/fixture-vm') {
      res.writeHead(204).end()
    } else {
      res.writeHead(307, { location: '/never-follow' }).end()
    }
  }).listen(0, '127.0.0.1')
  await once(fixture, 'listening')
  try {
    const options = { apiBaseUrl: 'http://127.0.0.1:' + fixture.address().port, apiKey: 'dummy-token' }
    const sandbox = await Sandbox.create({ client: options })
    assert.equal(sandbox.sandboxId, 'fixture-vm')
    await sandbox.kill()
    const client = new CorevelosClient(options)
    await assert.rejects(client.request(z.unknown(), { path: '/redirect' }))
    await assert.rejects(client.request(z.unknown(), { path: '@elsewhere.test/' }), /relative/)
    assert.throws(() => new CorevelosClient({ apiBaseUrl: 'http://elsewhere.test' }), /HTTPS/)
    assert.deepEqual(calls.map(call => call[1]), ['/api/v1/sandboxes', '/api/v1/sandboxes/fixture-vm', '/redirect'])
    assert.ok(calls.every(call => call[2] === 'Bearer dummy-token'))
  } finally {
    fixture.closeAllConnections()
    await new Promise(resolve => fixture.close(resolve))
  }
})

test('supports Hosting, scheduled job runs, and current limits/billing surface', async () => {
  const serviceId = 'svc_0123456789abcdef0123456789abcdef'
  const releaseId = '11111111-1111-4111-8111-111111111111'
  const requestId = '22222222-2222-4222-8222-222222222222'
  const now = '2026-12-06T00:00:00.000Z'
  const calls = []
  const fixture = createServer((req, res) => {
    calls.push([req.method, req.url])
    if (req.url === '/api/v1/limits') {
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({
        maxSandboxTimeoutSeconds: 3600,
        defaultSandboxTimeoutSeconds: 600,
        maxCommandTimeoutMs: 600000,
        defaultCommandTimeoutMs: 120000,
        defaultCodeTimeoutMs: 120000,
        bodyLimitBytes: 8388608,
        maxUploadBytes: 33554432,
        maxDownloadBytes: 33554432,
      }))
    } else if (req.url === '/api/v1/hosting/services' && req.method === 'POST') {
      res.writeHead(201, { 'content-type': 'application/json' }).end(JSON.stringify({
        id: serviceId,
        projectId: 'proj_demo',
        name: 'demo-app',
        mode: 'https',
        port: 8080,
        endpoint: null,
        sandboxId: null,
        pendingSandboxId: null,
        createdAt: now,
      }))
    } else if (req.url === `/api/v1/hosting/services/${serviceId}/releases` && req.method === 'POST') {
      res.writeHead(202, { 'content-type': 'application/json' }).end(JSON.stringify({
        id: releaseId,
        serviceId,
        status: 'queued',
        spec: {
          source: { kind: 'github', repository: 'corevelos/demo', ref: 'main', builder: 'auto' },
          targetPort: 'auto',
          readinessTimeoutSeconds: 60,
        },
        rollbackFrom: null,
        recoveryFrom: null,
        sandboxId: null,
        failure: null,
        activatedAt: null,
        createdAt: now,
        updatedAt: now,
      }))
    } else if (req.url === '/api/v1/schedules' && req.method === 'POST') {
      res.writeHead(201, { 'content-type': 'application/json' }).end(JSON.stringify({
        scheduleId: 'sched_1',
        name: 'nightly',
        projectId: null,
        cron: '0 2 * * *',
        enabled: true,
        sandbox: {},
        job: { command: 'echo ok', timeoutMs: 5000 },
        nextRunAt: now,
        lastRunAt: null,
        lastRunStatus: null,
        lastRunError: null,
        createdAt: now,
        updatedAt: now,
      }))
    } else if (req.url === '/api/v1/schedules/sched_1/runs') {
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({
        runs: [{ runAt: now, scheduledFor: now, finishedAt: now, status: 'fired', sandboxId: 'sbx_1', exitCode: 0, failure: null }],
        nextCursor: null,
      }))
    } else {
      res.writeHead(404).end()
    }
  }).listen(0, '127.0.0.1')
  await once(fixture, 'listening')
  try {
    const client = new CorevelosClient({ apiBaseUrl: 'http://127.0.0.1:' + fixture.address().port, apiKey: 'dummy-token' })
    const limits = await getLimits(client)
    assert.equal(limits.maxSandboxTimeoutSeconds, 3600)
    assert.equal('resources' in limits, false)
    const hosting = new Hosting(client)
    const service = await hosting.create({ projectId: 'proj_demo', name: 'demo-app', mode: 'https', port: 8080 })
    assert.equal(service.id, serviceId)
    const release = await hosting.deploy(serviceId, {
      requestId,
      spec: { source: { kind: 'github', repository: 'corevelos/demo' }, targetPort: 'auto' },
    })
    assert.equal(release.id, releaseId)
    const schedules = new Schedules(client)
    const schedule = await schedules.create({ name: 'nightly', cron: '0 2 * * *', job: { command: 'echo ok', timeoutMs: 5000 } })
    assert.equal(schedule.job?.command, 'echo ok')
    const runs = await schedules.runs('sched_1')
    assert.equal(runs.runs[0]?.exitCode, 0)
    const billing = new Billing(client)
    assert.equal('wallet' in billing, false)
    assert.equal('listPayments' in billing, false)
    assert.equal(calls.length, 5)
  } finally {
    fixture.closeAllConnections()
    await new Promise(resolve => fixture.close(resolve))
  }
})

test('supports 1.1.0 parallel retry backoff, bulk metadata ops, signed preview URLs, scoped tokens, file watch, and Tenants', async () => {
  const now = '2026-12-08T00:00:00.000Z'
  let createAttempts = 0
  let lastIdempotencyKey = ''
  const fixture = createServer(async (req, res) => {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : undefined
    if (req.url === '/api/v1/sandboxes' && req.method === 'POST') {
      createAttempts += 1
      lastIdempotencyKey = String(req.headers['idempotency-key'] ?? '')
      if (createAttempts === 1) {
        res.writeHead(429, { 'content-type': 'application/json', 'retry-after': '0' }).end(JSON.stringify({
          error: { code: 'rate_limited', message: 'Slow down' },
        }))
        return
      }
      res.writeHead(201, { 'content-type': 'application/json' }).end(JSON.stringify({
        sandboxId: 'sbx_p2',
        template: 'default',
        state: 'running',
        metadata: body.metadata ?? {},
        startedAt: now,
        autoPause: true,
        autoResume: true,
        exposure: 'restricted',
        domain: 'sbx-p2.example.test',
      }))
    } else if (req.url === '/api/v1/sandboxes/bulk-kill' && req.method === 'POST') {
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({
        matched: 2, killed: 2, sandboxIds: ['sbx_a', 'sbx_b'], failed: [], dryRun: false,
      }))
    } else if (req.url === '/api/v1/sandboxes/summary' && req.method === 'GET') {
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({
        observedAt: now, running: 2, paused: 1, pausing: 0, maxActiveMachines: 50, maxPausedMachines: 200,
        allocatedCpuMilli: 4000, allocatedMemoryMib: 4096, burnRateMicrosPerHour: 120000, tierId: 'starter', currency: 'USD',
      }))
    } else if (req.url?.startsWith('/api/v1/sandboxes/groups') && req.method === 'GET') {
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({
        groupBy: 'run_id', observedAt: now, availableKeys: ['run_id'], totalSandboxes: 2,
        groups: [{ groupKey: 'run_id', groupValue: 'eval-1', running: 2, paused: 0, pausing: 0, total: 2, earliestStartedAt: now, elapsedSeconds: 30, estimatedCostMicros: 500, burnRateMicrosPerHour: 120000, projectIds: ['proj_1'] }],
      }))
    } else if (req.url === '/api/v1/sandboxes/sbx_p2/preview-token' && req.method === 'POST') {
      res.writeHead(201, { 'content-type': 'application/json' }).end(JSON.stringify({
        sandboxId: 'sbx_p2', port: 3000, token: 'cvp_signed', url: 'https://api.corevelos.com/api/v1/preview/sbx_p2/3000/?token=cvp_signed',
        expiresAt: now, exposure: 'restricted',
      }))
    } else if (req.url === '/api/v1/sandboxes/sbx_p2/tokens' && req.method === 'POST') {
      res.writeHead(201, { 'content-type': 'application/json' }).end(JSON.stringify({
        sandboxId: 'sbx_p2', token: 'cvs_scoped', scopes: ['files', 'ports'], allowedPorts: [3000], expiresAt: now,
      }))
    } else if (req.url?.startsWith('/api/v1/sandboxes/sbx_p2/files/watch') && req.method === 'GET') {
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      res.write(`data: ${JSON.stringify({ type: 'ready', path: '/workspace', timestamp: now })}\n\n`)
      res.write(`data: ${JSON.stringify({ type: 'change', event: 'write', path: '/workspace/a.ts', entryType: 'file', size: 12, timestamp: now })}\n\n`)
      res.end()
    } else if (req.url === '/api/v1/projects/proj_1/tenants/usr_42/quota' && req.method === 'PUT') {
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({
        projectId: 'proj_1', tenantId: 'usr_42', maxRunningSandboxes: 2, maxPausedSandboxes: 5,
        spendCapMicros: 5000000, status: 'active', pausedReason: null, createdAt: now, updatedAt: now,
      }))
    } else if (req.url === '/api/v1/projects/proj_1/tenants' && req.method === 'GET') {
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({
        projectId: 'proj_1',
        tenants: [{
          projectId: 'proj_1', tenantId: 'usr_42', periodStart: now, periodEnd: now, status: 'active', pausedReason: null,
          runningSandboxes: 1, pausedSandboxes: 0, maxRunningSandboxes: 2, maxPausedSandboxes: 5,
          spendCapMicros: 5000000, spendMicros: 1000, remainingMicros: 4999000, currency: 'USD', byMeter: { cpu_ms: 1000 },
        }],
      }))
    } else {
      res.writeHead(404).end()
    }
  }).listen(0, '127.0.0.1')
  await once(fixture, 'listening')
  try {
    const client = new CorevelosClient({
      apiBaseUrl: 'http://127.0.0.1:' + fixture.address().port,
      apiKey: 'dummy-token',
      retryBaseDelayMs: 10,
      retryMaxDelayMs: 25,
    })
    const sb = await Sandbox.create({
      client,
      exposure: 'restricted',
      autoPause: true,
      autoResume: true,
      idleTimeoutSeconds: 300,
      pausedTtlSeconds: 604800,
      metadata: { run_id: 'eval-1', tenant_id: 'usr_42' },
    })
    assert.equal(createAttempts, 2)
    assert.ok(lastIdempotencyKey.length >= 8)
    assert.equal(sb.sandboxId, 'sbx_p2')

    const signedUrl = await sb.getPreviewUrl(3000, { signed: true, ttlSeconds: 900 })
    assert.match(signedUrl, /token=cvp_signed/)
    const scoped = await sb.createScopedToken({ scopes: ['files', 'ports'], allowedPorts: [3000] })
    assert.equal(scoped.token, 'cvs_scoped')

    const watched = []
    for await (const ev of sb.files.watch('/workspace')) watched.push(ev)
    assert.equal(watched.length, 2)
    assert.equal(watched[1].type, 'change')

    const summary = await Sandbox.getQuotaSummary({ client })
    assert.equal(summary.maxActiveMachines, 50)
    const groups = await Sandbox.listGroups({ client, groupBy: 'run_id' })
    assert.equal(groups.groups[0]?.groupValue, 'eval-1')
    const killed = await Sandbox.bulkKill({ client, metadata: { run_id: 'eval-1' } })
    assert.equal(killed.killed, 2)

    const tenants = new Tenants(client)
    const quota = await tenants.upsertQuota('proj_1', 'usr_42', { maxRunningSandboxes: 2, spendCapMicros: 5000000 })
    assert.equal(quota.maxRunningSandboxes, 2)
    const list = await tenants.list('proj_1')
    assert.equal(list.tenants[0]?.tenantId, 'usr_42')
  } finally {
    fixture.closeAllConnections()
    await new Promise(resolve => fixture.close(resolve))
  }
})

test('serializes rootfsSize and bundles all 14 canonical Agent Skills', async () => {
  const { readdirSync, readFileSync } = await import('node:fs')
  const { fileURLToPath } = await import('node:url')
  const skillsDir = fileURLToPath(new URL('../skills', import.meta.url))
  const expected = [
    'corevelos',
    'corevelos-account',
    'corevelos-automation',
    'corevelos-byoc',
    'corevelos-databases',
    'corevelos-desktop',
    'corevelos-evals-and-sdks',
    'corevelos-hosting',
    'corevelos-networking',
    'corevelos-runtime',
    'corevelos-self-hosting',
    'corevelos-ssh',
    'corevelos-state',
    'corevelos-templates',
  ]
  const found = readdirSync(skillsDir, { withFileTypes: true })
    .filter(d => d.isDirectory())
    .map(d => d.name)
    .sort()
  assert.deepEqual(found, expected)
  for (const name of expected) {
    const text = readFileSync(new URL(`../skills/${name}/SKILL.md`, import.meta.url), 'utf8')
    assert.ok(text.includes(`name: ${name}\n`), `Missing frontmatter name for ${name}`)
  }

  let receivedBody = null
  const fixture = createServer(async (req, res) => {
    const chunks = []
    for await (const c of req) chunks.push(c)
    if (req.url === '/api/v1/sandboxes' && req.method === 'POST') {
      receivedBody = JSON.parse(Buffer.concat(chunks).toString('utf8'))
      res.writeHead(201, { 'content-type': 'application/json' }).end(JSON.stringify({
        sandboxId: 'sbx_disk', template: 'default', state: 'running', metadata: {}, startedAt: '2026-12-12T00:00:00.000Z',
      }))
    } else {
      res.writeHead(204).end()
    }
  }).listen(0, '127.0.0.1')
  await once(fixture, 'listening')
  try {
    const client = new CorevelosClient({ apiBaseUrl: 'http://127.0.0.1:' + fixture.address().port, apiKey: 'dummy-token' })
    const sb = await Sandbox.create({ client, cpu: 2000, memory: 2048, rootfsSize: '10Gi' })
    assert.equal(receivedBody?.rootfsSize, '10Gi')
    await sb.kill()
    await assert.rejects(Sandbox.create({ client, rootfsSize: '300Mi' }), /512Mi/)
  } finally {
    fixture.closeAllConnections()
    await new Promise(resolve => fixture.close(resolve))
  }
})

test('supports 1.3.0 Managed PostgreSQL 17, rootfsSize helpers, and Schedules parity', async () => {
  const { Databases, Schedules, Hosting, parseRootfsSizeMib, formatRootfsSizeMib } = await import('../dist/index.js')
  assert.equal(parseRootfsSizeMib('10Gi'), 10240)
  assert.equal(formatRootfsSizeMib(10240), '10Gi')

  const recorded = []
  const now = '2026-12-14T00:00:00.000Z'
  const dbRecord = {
    id: 'db_1234567890', subjectId: 'user_1', projectId: null, name: 'app-prod', slug: 'app-prod-123',
    engine: 'postgres', version: '17', state: 'running', sandboxId: 'sbx_1', parentDatabaseId: null,
    branchName: null, databaseName: 'app', username: 'corevelos_admin', cpuMilli: 1000, memoryMib: 2048,
    storageMib: 5120, diskUsedMib: 32, autoPause: true, idleTimeoutSeconds: 300,
    coldArchiveAfterPauseSeconds: 1800, publicAccess: true, poolingEnabled: true, ipAllowlist: [],
    activeConnections: 0, lastActivityAt: now, lastWakeLatencyMs: null, pausedAt: null, archivedAt: null,
    lastBackupAt: null, pitrEnabled: false, pitrEarliestAt: null, pitrLatestAt: null,
    connection: {
      host: 'app-prod-123.db.corevelos.com', poolerHost: 'app-prod-123-pooler.db.corevelos.com',
      port: 5432, database: 'app', username: 'corevelos_admin', sslMode: 'require',
      directUriMasked: 'postgresql://corevelos_admin:********@app-prod-123.db.corevelos.com:5432/app?sslmode=require',
      poolerUriMasked: 'postgresql://corevelos_admin:********@app-prod-123-pooler.db.corevelos.com:5432/app?sslmode=require',
    },
    lastError: null, createdAt: now, updatedAt: now, branchCount: 0, backupConfigured: false,
  }
  const fixture = createServer(async (req, res) => {
    const chunks = []
    for await (const c of req) chunks.push(c)
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : null
    recorded.push({ method: req.method, url: req.url, body })
    if (req.url === '/api/v1/databases' && req.method === 'POST') {
      res.writeHead(201, { 'content-type': 'application/json' }).end(JSON.stringify(dbRecord))
    } else if (req.url === '/api/v1/databases/db_1234567890/studio/query' && req.method === 'POST') {
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({
        command: 'SELECT', columns: [{ name: 'ok', dataTypeId: 23 }], rows: [{ ok: 1 }],
        rowCount: 1, truncated: false, durationMs: 2,
      }))
    } else if (req.url === '/api/v1/databases/db_1234567890' && req.method === 'DELETE') {
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ deleted: true, databaseId: 'db_1234567890' }))
    } else if (req.url === '/api/v1/schedules' && req.method === 'POST') {
      res.writeHead(201, { 'content-type': 'application/json' }).end(JSON.stringify({
        scheduleId: 'sch_1', subjectId: 'user_1', projectId: null, name: 'nightly', cron: '0 * * * *',
        enabled: true, sandbox: body.sandbox, job: null, nextRunAt: now, lastRunAt: null,
        lastRunStatus: null, lastRunError: null, lastSandboxId: null, createdAt: now, updatedAt: now,
      }))
    } else if (req.url === '/api/v1/hosting/catalog' && req.method === 'GET') {
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify([]))
    } else {
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ ok: true }))
    }
  }).listen(0, '127.0.0.1')
  await once(fixture, 'listening')
  try {
    const client = new CorevelosClient({ apiBaseUrl: 'http://127.0.0.1:' + fixture.address().port, apiKey: 'dummy-token' })
    const dbs = new Databases(client)
    const created = await dbs.create({ name: 'app-prod', cpuMilli: 1000, memoryMib: 2048, storageMib: 5120 })
    assert.equal(created.id, 'db_1234567890')
    const q = await dbs.runQuery('db_1234567890', { sql: 'SELECT 1 AS ok', readOnly: true })
    assert.equal(q.rows[0].ok, 1)
    assert.equal((await dbs.delete('db_1234567890')).deleted, true)

    const schedules = new Schedules(client)
    await schedules.create({
      name: 'nightly', cron: '0 * * * *',
      sandbox: { cpu: 2000, memory: 2048, rootfsSize: '15Gi', backend: 'cubestor', idleTimeoutSeconds: 300, pausedTtlSeconds: 3600 },
    })
    const schReq = recorded.find(r => r.url === '/api/v1/schedules')
    assert.equal(schReq.body.sandbox.rootfsSize, '15Gi')
    assert.equal(schReq.body.sandbox.backend, 'cubestor')
    assert.equal(schReq.body.sandbox.idleTimeoutSeconds, 300)

    const hosting = new Hosting(client)
    assert.deepEqual(await hosting.catalog(), [])
  } finally {
    fixture.closeAllConnections()
    await new Promise(resolve => fixture.close(resolve))
  }
})

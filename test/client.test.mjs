import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { test } from 'node:test'
import { z } from 'zod'
import { Billing, CorevelosClient, Hosting, Sandbox, Schedules, getLimits } from '../dist/index.js'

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

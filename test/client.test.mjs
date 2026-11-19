import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { test } from 'node:test'
import { z } from 'zod'
import { CorevelosClient, Sandbox } from '../dist/index.js'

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

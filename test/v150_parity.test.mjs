import assert from 'node:assert/strict'
import { once } from 'node:events'
import http from 'node:http'
import test from 'node:test'
import { CorevelosClient, Hosting, Sandbox } from '../dist/index.js'

test('supports 1.5.0 Hosting previews/binding/clients/dns/github and Sandbox AI Gateway methods', async () => {
  const seen = []
  const server = http.createServer(async (req, res) => {
    const chunks = []
    for await (const c of req) chunks.push(c)
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : undefined
    seen.push({ method: req.method, url: req.url, body })
    res.setHeader('content-type', 'application/json')

    if (req.url === '/api/v1/hosting/services/svc_11111111111111111111111111111111' && req.method === 'GET') {
      res.end(JSON.stringify({
        id: 'svc_11111111111111111111111111111111', projectId: 'proj_1', name: 'api', mode: 'https',
        port: 4000, endpoint: 'https://api.example.test', sandboxId: null, pendingSandboxId: null,
        createdAt: '2026-12-21T00:00:00.000Z',
      }))
      return
    }
    if (req.url === '/api/v1/hosting/services?projectId=proj_1') {
      res.end(JSON.stringify({
        services: [
          { id: 'svc_11111111111111111111111111111111', projectId: 'proj_1', name: 'api', mode: 'https', port: 4000, endpoint: null, sandboxId: null, pendingSandboxId: null, createdAt: '2026-12-21T00:00:00.000Z' },
          { id: 'svc_22222222222222222222222222222222', projectId: 'proj_1', name: 'api-pr-9', mode: 'https', port: 4000, endpoint: null, sandboxId: null, pendingSandboxId: null, createdAt: '2026-12-21T00:00:00.000Z', previewOfServiceId: 'svc_11111111111111111111111111111111', pullRequestNumber: 9 },
          { id: 'svc_33333333333333333333333333333333', projectId: 'proj_1', name: 'api-pr-2', mode: 'https', port: 4000, endpoint: null, sandboxId: null, pendingSandboxId: null, createdAt: '2026-12-21T00:00:00.000Z', previewOfServiceId: 'svc_11111111111111111111111111111111', pullRequestNumber: 2 },
        ],
        sharedOutboundIpv4: null, customDomainsAvailable: true, publicTcpAvailable: false,
      }))
      return
    }
    if (req.url === '/api/v1/hosting/services/svc_11111111111111111111111111111111/binding?initial=true' && req.method === 'PUT') {
      res.end(JSON.stringify({ gateway: 'wss://connect.example.test', serviceId: 'svc_11111111111111111111111111111111', token: 'tok_1', port: 4000 }))
      return
    }
    if (req.url === '/api/v1/hosting/services/svc_11111111111111111111111111111111/binding' && req.method === 'DELETE') {
      res.statusCode = 204
      res.end()
      return
    }
    if (req.url === '/api/v1/hosting/services/svc_11111111111111111111111111111111/client' && req.method === 'POST') {
      res.end(JSON.stringify({ gateway: 'wss://connect.example.test', serviceId: 'svc_11111111111111111111111111111111', token: 'tok_2', port: 4000 }))
      return
    }
    if (req.url === '/api/v1/hosting/services/svc_11111111111111111111111111111111/client' && req.method === 'DELETE') {
      res.statusCode = 204
      res.end()
      return
    }
    if (req.url === '/api/v1/hosting/services/svc_11111111111111111111111111111111/domains/app.example.com/dns-connect' && req.method === 'POST') {
      res.end(JSON.stringify({ url: 'https://dns.example.test/connect' }))
      return
    }
    if (req.url === '/api/v1/hosting/github/connect' && req.method === 'POST') {
      res.end(JSON.stringify({ url: 'https://github.com/apps/corevelos/installations/new' }))
      return
    }
    if (req.url === '/api/v1/hosting/github/installations/4201' && req.method === 'DELETE') {
      res.statusCode = 204
      res.end()
      return
    }
    if (req.url === '/api/v1/sandboxes/sbx_1/ai-gateway' && req.method === 'GET') {
      res.end(JSON.stringify({ configured: true, enabled: false, mode: 'byok', model: null, baseUrl: null, expiresAt: null, availableModels: [] }))
      return
    }
    if (req.url === '/api/v1/sandboxes/sbx_1/ai-gateway' && req.method === 'POST') {
      res.end(JSON.stringify({ configured: true, enabled: true, mode: 'auto', model: 'gpt-4o', baseUrl: 'https://ai.example.test', expiresAt: null, availableModels: [] }))
      return
    }
    res.statusCode = 404
    res.end(JSON.stringify({ error: { code: 'not_found', message: `Unexpected ${req.method} ${req.url}` } }))
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const baseUrl = `http://127.0.0.1:${server.address().port}`
  try {
    const client = new CorevelosClient({ apiBaseUrl: baseUrl, apiKey: 'cv_test' })
    const hosting = new Hosting(client)
    const id = 'svc_11111111111111111111111111111111'
    const previews = await hosting.previews(id)
    assert.deepEqual(previews.previews.map((p) => p.pullRequestNumber), [2, 9])
    assert.equal((await hosting.bind(id, 'sbx_1', { startConnector: false, initial: true })).port, 4000)
    await hosting.unbind(id)
    assert.equal((await hosting.createClient(id)).token, 'tok_2')
    await hosting.revokeClient(id)
    assert.equal((await hosting.dnsConnect(id, 'app.example.com')).url, 'https://dns.example.test/connect')
    assert.match((await hosting.githubConnect({ projectId: 'proj_1' })).url, /^https:\/\/github\.com\//)
    await hosting.disconnectGitHubInstallation(4201)

    const sb = Sandbox.connect('sbx_1', client)
    assert.equal((await sb.getAiGateway()).mode, 'byok')
    assert.equal((await sb.setAiGateway({ enabled: true, model: 'gpt-4o', ttlSeconds: 600 })).enabled, true)
  } finally {
    server.close()
  }
})

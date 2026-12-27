import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { test } from 'node:test'
import {
  CorevelosContractError,
  Sandbox,
} from '../dist/index.js'
import * as contractIndex from '../dist/contract/index.js'
import * as sshContract from '../dist/contract/ssh.js'
import {
  CreateSshKeyResponseSchema,
  CreateSshTokenResponseSchema,
  ListSshKeysResponseSchema,
  ListSshTokensResponseSchema,
  SshAccessAuditSchema,
  SshAccessEndpointSchema,
  SshAuthEventSchema,
} from '../dist/contract/ssh.js'

const NOW = '2026-12-26T00:00:00.000Z'
const SANDBOX_ID = 'sbx_ssh'
const HOST = `8081-${SANDBOX_ID}.ssh.example.test`
const PROXY_COMMAND = `corevelos sandbox ssh-proxy ${SANDBOX_ID}`
const SSH_USERNAME = 'corevelos'
const PUBLIC_KEY =
  'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAITestPublicKeyMaterial0000000000000000000000'
const PRIVATE_KEY_PEM =
  '-----BEGIN OPENSSH PRIVATE KEY-----\nZmFrZS10ZXN0LWtleS1tYXRlcmlhbA==\n-----END OPENSSH PRIVATE KEY-----\n'
const SSH_ACCESS = {
  domain: 'ssh.example.test',
  wsPort: 8081,
  publicPort: 443,
  username: SSH_USERNAME,
  proxyCommand: PROXY_COMMAND,
}
const SSH_AUDIT = {
  sandboxId: SANDBOX_ID,
  username: SSH_USERNAME,
  activeSessions: 1,
  accepted: 4,
  failed: 2,
  logAvailable: true,
  recent: [
    {
      event: 'accepted',
      user: SSH_USERNAME,
      fingerprint: 'SHA256:testkeyfingerprint',
      source: '203.0.113.10',
      reason: null,
    },
    {
      event: 'failed',
      user: SSH_USERNAME,
      fingerprint: null,
      source: '198.51.100.7',
      reason: 'invalid public key',
    },
  ],
  alert: { threshold: 5, triggered: false },
  checkedAt: NOW,
}
const TOKEN_RECORD = {
  id: 'sshtok_1',
  sandboxId: SANDBOX_ID,
  label: 'laptop',
  createdAt: NOW,
  expiresAt: NOW,
  revokedAt: null,
  lastUsedAt: null,
  active: true,
}
const KEY_RECORD = {
  id: 'sshkey_1',
  sandboxId: SANDBOX_ID,
  label: 'workstation',
  createdAt: NOW,
  expiresAt: null,
  revokedAt: null,
  lastUsedAt: null,
  active: true,
  fingerprint: 'SHA256:testkeyfingerprint',
}

test('SSH access uses direct WebSocket routes and returns one-time private keys', async () => {
  const calls = []
  const fixture = createServer(async (req, res) => {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const body = chunks.length === 0 ? null : JSON.parse(Buffer.concat(chunks).toString('utf8'))
    calls.push({ method: req.method, url: req.url, body })
    res.setHeader('content-type', 'application/json')

    if (req.url === `/api/v1/sandboxes/${SANDBOX_ID}/ssh-tokens` && req.method === 'POST') {
      res.writeHead(201).end(JSON.stringify({
        record: TOKEN_RECORD,
        privateKey: PRIVATE_KEY_PEM,
        host: HOST,
        port: 443,
        username: SSH_USERNAME,
        hostKey: 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAITestHostKeyMaterial00000000000000000000',
        proxyCommand: PROXY_COMMAND,
        command: `corevelos sandbox ssh ${SANDBOX_ID}`,
      }))
      return
    }
    if (req.url === `/api/v1/sandboxes/${SANDBOX_ID}/ssh-tokens` && req.method === 'GET') {
      res.writeHead(200).end(JSON.stringify({
        items: [{ ...TOKEN_RECORD, lastUsedAt: NOW }],
        sshAccess: SSH_ACCESS,
      }))
      return
    }
    if (req.url === `/api/v1/sandboxes/${SANDBOX_ID}/ssh-tokens/sshtok_1` && req.method === 'DELETE') {
      res.writeHead(200).end(JSON.stringify({ revoked: true }))
      return
    }
    if (req.url === `/api/v1/sandboxes/${SANDBOX_ID}/ssh-tokens` && req.method === 'DELETE') {
      res.writeHead(200).end(JSON.stringify({ revoked: 2 }))
      return
    }
    if (req.url === `/api/v1/sandboxes/${SANDBOX_ID}/ssh-keys` && req.method === 'POST') {
      res.writeHead(201).end(JSON.stringify({
        record: KEY_RECORD,
        host: HOST,
        port: 443,
        username: SSH_USERNAME,
        hostKey: 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAITestHostKeyMaterial00000000000000000000',
        proxyCommand: PROXY_COMMAND,
        command: `ssh -i ~/.ssh/id_ed25519 -o ProxyCommand='${PROXY_COMMAND}' ${SSH_USERNAME}@${SANDBOX_ID}`,
      }))
      return
    }
    if (req.url === `/api/v1/sandboxes/${SANDBOX_ID}/ssh-keys` && req.method === 'GET') {
      res.writeHead(200).end(JSON.stringify({
        items: [{ ...KEY_RECORD, lastUsedAt: NOW }],
        sshAccess: SSH_ACCESS,
      }))
      return
    }
    if (req.url === `/api/v1/sandboxes/${SANDBOX_ID}/ssh-keys/sshkey_1` && req.method === 'DELETE') {
      res.writeHead(200).end(JSON.stringify({ revoked: true }))
      return
    }
    if (req.url === `/api/v1/sandboxes/${SANDBOX_ID}/ssh-keys` && req.method === 'DELETE') {
      res.writeHead(200).end(JSON.stringify({ revoked: 1 }))
      return
    }
    if (req.url === `/api/v1/sandboxes/${SANDBOX_ID}/ssh-audit` && req.method === 'GET') {
      res.writeHead(200).end(JSON.stringify(SSH_AUDIT))
      return
    }
    res.writeHead(404).end(JSON.stringify({ error: { code: 'not_found', message: 'unknown route' } }))
  }).listen(0, '127.0.0.1')
  await once(fixture, 'listening')

  try {
    const sandbox = Sandbox.connect(SANDBOX_ID, {
      apiBaseUrl: 'http://127.0.0.1:' + fixture.address().port,
      apiKey: 'dummy-token',
    })

    const token = await sandbox.createSshToken({ label: 'laptop', ttlSeconds: 120 })
    assert.equal(token.privateKey, PRIVATE_KEY_PEM)
    assert.equal('token' in token, false)
    assert.equal(token.host, HOST)
    assert.equal(token.port, 443)
    assert.equal(token.username, SSH_USERNAME)
    assert.equal(
      token.hostKey,
      'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAITestHostKeyMaterial00000000000000000000',
    )
    assert.equal(token.proxyCommand, PROXY_COMMAND)
    assert.equal(token.command, `corevelos sandbox ssh ${SANDBOX_ID}`)
    assert.equal(token.record.id, 'sshtok_1')

    const tokenList = await sandbox.listSshTokens()
    assert.equal(tokenList.items[0].lastUsedAt, NOW)
    assert.deepEqual(tokenList.sshAccess, SSH_ACCESS)
    assert.equal(tokenList.gateway, undefined)
    assert.equal('gateway' in tokenList, false)

    assert.deepEqual(await sandbox.revokeSshToken('sshtok_1'), { revoked: true })
    assert.deepEqual(await sandbox.revokeAllSshTokens(), { revoked: 2 })

    const key = await sandbox.createSshKey({
      publicKey: PUBLIC_KEY,
      label: 'workstation',
      ttlSeconds: 3600,
    })
    assert.equal(key.username, SSH_USERNAME)
    assert.equal(
      key.hostKey,
      'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAITestHostKeyMaterial00000000000000000000',
    )
    assert.equal(key.host, HOST)
    assert.equal(key.port, 443)
    assert.equal(key.proxyCommand, PROXY_COMMAND)
    assert.equal(key.command, `ssh -i ~/.ssh/id_ed25519 -o ProxyCommand='${PROXY_COMMAND}' ${SSH_USERNAME}@${SANDBOX_ID}`)
    assert.equal(key.record.fingerprint, 'SHA256:testkeyfingerprint')

    const keyList = await sandbox.listSshKeys()
    assert.equal(keyList.items[0].fingerprint, 'SHA256:testkeyfingerprint')
    assert.deepEqual(keyList.sshAccess, SSH_ACCESS)
    assert.equal('gateway' in keyList, false)

    assert.deepEqual(await sandbox.revokeSshKey('sshkey_1'), { revoked: true })
    assert.deepEqual(await sandbox.revokeAllSshKeys(), { revoked: 1 })

    const audit = await sandbox.getSshAudit()
    assert.deepEqual(audit, SSH_AUDIT)
    assert.equal(audit.activeSessions, 1)
    assert.equal(audit.alert.threshold, 5)
    assert.equal(audit.recent[1].event, 'failed')

    await assert.rejects(sandbox.createSshToken({ ttlSeconds: 1 }), /too small|>=60|greater/i)
    assert.equal(calls.length, 9)
    assert.deepEqual(calls.map((call) => [call.method, call.url]), [
      ['POST', '/api/v1/sandboxes/sbx_ssh/ssh-tokens'],
      ['GET', '/api/v1/sandboxes/sbx_ssh/ssh-tokens'],
      ['DELETE', '/api/v1/sandboxes/sbx_ssh/ssh-tokens/sshtok_1'],
      ['DELETE', '/api/v1/sandboxes/sbx_ssh/ssh-tokens'],
      ['POST', '/api/v1/sandboxes/sbx_ssh/ssh-keys'],
      ['GET', '/api/v1/sandboxes/sbx_ssh/ssh-keys'],
      ['DELETE', '/api/v1/sandboxes/sbx_ssh/ssh-keys/sshkey_1'],
      ['DELETE', '/api/v1/sandboxes/sbx_ssh/ssh-keys'],
      ['GET', '/api/v1/sandboxes/sbx_ssh/ssh-audit'],
    ])
    assert.deepEqual(calls[0].body, { label: 'laptop', ttlSeconds: 120 })
    assert.deepEqual(calls[4].body, {
      publicKey: PUBLIC_KEY,
      label: 'workstation',
      ttlSeconds: 3600,
    })
  } finally {
    fixture.closeAllConnections()
    await new Promise((resolve) => fixture.close(resolve))
  }
})

test('createSshToken rejects the legacy token-only response shape', async () => {
  const fixture = createServer((_req, res) => {
    res.writeHead(201, { 'content-type': 'application/json' }).end(JSON.stringify({
      record: TOKEN_RECORD,
      token: 'cvssh_legacy',
      host: 'ssh.example.test',
      port: 2222,
      username: 'cvssh_legacy',
      command: 'ssh -p 2222 cvssh_legacy@ssh.example.test',
    }))
  }).listen(0, '127.0.0.1')
  await once(fixture, 'listening')

  try {
    const sandbox = Sandbox.connect(SANDBOX_ID, {
      apiBaseUrl: 'http://127.0.0.1:' + fixture.address().port,
      apiKey: 'dummy-token',
    })
    await assert.rejects(
      sandbox.createSshToken({ label: 'laptop' }),
      (error) => error instanceof CorevelosContractError
        && error.issues.some((issue) => issue.path.includes('privateKey')),
    )
  } finally {
    fixture.closeAllConnections()
    await new Promise((resolve) => fixture.close(resolve))
  }
})

test('getPreviewUrls aliases the preview-urls route and caches the domain', async () => {
  const seen = []
  const fixture = createServer((req, res) => {
    seen.push(req.url)
    if (req.url === `/api/v1/sandboxes/${SANDBOX_ID}/preview-urls`) {
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({
        sandboxId: SANDBOX_ID,
        domain: 'ssh.example.test',
        exposure: 'restricted',
      }))
      return
    }
    res.writeHead(404, { 'content-type': 'application/json' }).end(JSON.stringify({ error: { code: 'not_found', message: 'unknown route' } }))
  }).listen(0, '127.0.0.1')
  await once(fixture, 'listening')

  try {
    const sandbox = Sandbox.connect(SANDBOX_ID, {
      apiBaseUrl: 'http://127.0.0.1:' + fixture.address().port,
      apiKey: 'dummy-token',
    })
    const info = await sandbox.getPreviewUrls()
    assert.equal(info.domain, 'ssh.example.test')
    assert.equal(info.exposure, 'restricted')
    assert.equal(await sandbox.getHost(3000), `3000-${SANDBOX_ID}.ssh.example.test`)
    assert.deepEqual(seen, [`/api/v1/sandboxes/${SANDBOX_ID}/preview-urls`])
  } finally {
    fixture.closeAllConnections()
    await new Promise((resolve) => fixture.close(resolve))
  }
})

test('SSH contract schemas use direct-WSS fields, expose audit schemas, and drop legacy gateway fields', () => {
  assert.equal('SshGatewayEndpointSchema' in sshContract, false)
  assert.equal('SshAccessAuditSchema' in sshContract, true)
  assert.equal('SshAuthEventSchema' in sshContract, true)
  assert.equal(contractIndex.SshAccessAuditSchema, SshAccessAuditSchema)
  assert.equal(contractIndex.SshAuthEventSchema, SshAuthEventSchema)

  const access = SshAccessEndpointSchema.safeParse(SSH_ACCESS)
  assert.equal(access.success, true)
  assert.equal(SshAccessEndpointSchema.safeParse({ domain: 'ssh.example.test' }).success, false)

  const token = {
    record: TOKEN_RECORD,
    privateKey: PRIVATE_KEY_PEM,
    host: HOST,
    port: 443,
    username: SSH_USERNAME,
    proxyCommand: PROXY_COMMAND,
    command: `corevelos sandbox ssh ${SANDBOX_ID}`,
  }
  const parsedToken = CreateSshTokenResponseSchema.safeParse({ ...token, token: 'cvssh_legacy' })
  assert.equal(parsedToken.success, true)
  assert.equal('token' in parsedToken.data, false)
  assert.equal(CreateSshTokenResponseSchema.safeParse({ ...token, privateKey: undefined }).success, false)

  const key = {
    record: KEY_RECORD,
    host: HOST,
    port: 443,
    username: SSH_USERNAME,
    proxyCommand: PROXY_COMMAND,
    command: `ssh -i ~/.ssh/id_ed25519 -o ProxyCommand='${PROXY_COMMAND}' ${SSH_USERNAME}@${SANDBOX_ID}`,
  }
  assert.equal(CreateSshKeyResponseSchema.safeParse(key).success, true)
  const legacyKey = { record: KEY_RECORD, host: 'ssh.example.test', port: 2222, username: SANDBOX_ID }
  assert.equal(CreateSshKeyResponseSchema.safeParse(legacyKey).success, false)

  const tokenList = ListSshTokensResponseSchema.safeParse({
    items: [TOKEN_RECORD],
    sshAccess: SSH_ACCESS,
    gateway: { host: 'ssh.example.test', port: 2222 },
  })
  assert.equal(tokenList.success, true)
  assert.equal('gateway' in tokenList.data, false)
  assert.deepEqual(tokenList.data.sshAccess, SSH_ACCESS)
  assert.equal(ListSshTokensResponseSchema.safeParse({ items: [TOKEN_RECORD] }).success, true)
  assert.equal(ListSshTokensResponseSchema.safeParse({ items: [TOKEN_RECORD], sshAccess: { domain: 'ssh.example.test' } }).success, false)

  const keyList = ListSshKeysResponseSchema.safeParse({
    items: [KEY_RECORD],
    sshAccess: SSH_ACCESS,
    gateway: { host: 'ssh.example.test', port: 2222 },
  })
  assert.equal(keyList.success, true)
  assert.equal('gateway' in keyList.data, false)
  assert.deepEqual(keyList.data.sshAccess, SSH_ACCESS)

  const audit = SshAccessAuditSchema.safeParse(SSH_AUDIT)
  assert.equal(audit.success, true)
  assert.deepEqual(audit.data, SSH_AUDIT)
  assert.equal(SshAccessAuditSchema.safeParse({ ...SSH_AUDIT, accepted: -1 }).success, false)
  assert.equal(SshAccessAuditSchema.safeParse({ ...SSH_AUDIT, alert: { threshold: 0, triggered: false } }).success, false)
  assert.equal(
    SshAccessAuditSchema.safeParse({
      ...SSH_AUDIT,
      recent: [{ ...SSH_AUDIT.recent[0], event: 'logout' }],
    }).success,
    false,
  )
  const { alert: _alert, ...withoutAlert } = SSH_AUDIT
  assert.equal(SshAccessAuditSchema.safeParse(withoutAlert).success, false)

  assert.equal(SshAuthEventSchema.safeParse(SSH_AUDIT.recent[0]).success, true)
  assert.equal(
    SshAuthEventSchema.safeParse({
      event: 'failed',
      user: null,
      fingerprint: null,
      source: null,
      reason: 'invalid public key',
    }).success,
    true,
  )
  assert.equal(
    SshAuthEventSchema.safeParse({ event: 'failed', user: null, fingerprint: null, source: null }).success,
    false,
  )
})

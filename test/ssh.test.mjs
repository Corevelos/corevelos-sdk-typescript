import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { test } from 'node:test'
import { Sandbox } from '../dist/index.js'

const NOW = '2026-12-26T00:00:00.000Z'
const PUBLIC_KEY =
  'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAITestPublicKeyMaterial0000000000000000000000'

test('SSH tokens and public keys use the sandbox SSH-gateway routes', async () => {
  const calls = []
  const fixture = createServer(async (req, res) => {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const body = chunks.length === 0 ? null : JSON.parse(Buffer.concat(chunks).toString('utf8'))
    calls.push({ method: req.method, url: req.url, body })
    res.setHeader('content-type', 'application/json')

    if (req.url === '/api/v1/sandboxes/sbx_ssh/ssh-tokens' && req.method === 'POST') {
      res.writeHead(201).end(JSON.stringify({
        record: {
          id: 'sshtok_1', sandboxId: 'sbx_ssh', label: 'laptop',
          createdAt: NOW, expiresAt: NOW, revokedAt: null, lastUsedAt: null, active: true,
        },
        token: 'cvssh_signed-token',
        host: 'ssh.example.test',
        port: 2222,
        username: 'cvssh_signed-token',
        command: 'ssh -p 2222 cvssh_signed-token@ssh.example.test',
      }))
      return
    }
    if (req.url === '/api/v1/sandboxes/sbx_ssh/ssh-tokens' && req.method === 'GET') {
      res.writeHead(200).end(JSON.stringify({
        items: [{
          id: 'sshtok_1', sandboxId: 'sbx_ssh', label: 'laptop',
          createdAt: NOW, expiresAt: NOW, revokedAt: null, lastUsedAt: NOW, active: true,
        }],
        gateway: { host: 'ssh.example.test', port: 2222 },
      }))
      return
    }
    if (req.url === '/api/v1/sandboxes/sbx_ssh/ssh-tokens/sshtok_1' && req.method === 'DELETE') {
      res.writeHead(200).end(JSON.stringify({ revoked: true }))
      return
    }
    if (req.url === '/api/v1/sandboxes/sbx_ssh/ssh-tokens' && req.method === 'DELETE') {
      res.writeHead(200).end(JSON.stringify({ revoked: 2 }))
      return
    }
    if (req.url === '/api/v1/sandboxes/sbx_ssh/ssh-keys' && req.method === 'POST') {
      res.writeHead(201).end(JSON.stringify({
        record: {
          id: 'sshkey_1', sandboxId: 'sbx_ssh', label: 'workstation',
          createdAt: NOW, expiresAt: null, revokedAt: null, lastUsedAt: null, active: true,
          fingerprint: 'SHA256:testkeyfingerprint',
        },
        host: 'ssh.example.test',
        port: 2222,
        username: 'sbx_ssh',
      }))
      return
    }
    if (req.url === '/api/v1/sandboxes/sbx_ssh/ssh-keys' && req.method === 'GET') {
      res.writeHead(200).end(JSON.stringify({
        items: [{
          id: 'sshkey_1', sandboxId: 'sbx_ssh', label: 'workstation',
          createdAt: NOW, expiresAt: null, revokedAt: null, lastUsedAt: NOW, active: true,
          fingerprint: 'SHA256:testkeyfingerprint',
        }],
        gateway: { host: 'ssh.example.test', port: 2222 },
      }))
      return
    }
    if (req.url === '/api/v1/sandboxes/sbx_ssh/ssh-keys/sshkey_1' && req.method === 'DELETE') {
      res.writeHead(200).end(JSON.stringify({ revoked: true }))
      return
    }
    if (req.url === '/api/v1/sandboxes/sbx_ssh/ssh-keys' && req.method === 'DELETE') {
      res.writeHead(200).end(JSON.stringify({ revoked: 1 }))
      return
    }
    res.writeHead(404).end(JSON.stringify({ error: { code: 'not_found', message: 'unknown route' } }))
  }).listen(0, '127.0.0.1')
  await once(fixture, 'listening')

  try {
    const sandbox = Sandbox.connect('sbx_ssh', {
      apiBaseUrl: 'http://127.0.0.1:' + fixture.address().port,
      apiKey: 'dummy-token',
    })

    const token = await sandbox.createSshToken({ label: 'laptop', ttlSeconds: 120 })
    assert.equal(token.token, 'cvssh_signed-token')
    assert.equal(token.command, 'ssh -p 2222 cvssh_signed-token@ssh.example.test')
    assert.equal(token.record.id, 'sshtok_1')

    const tokenList = await sandbox.listSshTokens()
    assert.equal(tokenList.items[0].lastUsedAt, NOW)
    assert.deepEqual(tokenList.gateway, { host: 'ssh.example.test', port: 2222 })

    assert.deepEqual(await sandbox.revokeSshToken('sshtok_1'), { revoked: true })
    assert.deepEqual(await sandbox.revokeAllSshTokens(), { revoked: 2 })

    const key = await sandbox.createSshKey({
      publicKey: PUBLIC_KEY,
      label: 'workstation',
      ttlSeconds: 3600,
    })
    assert.equal(key.username, 'sbx_ssh')
    assert.equal(key.record.fingerprint, 'SHA256:testkeyfingerprint')

    const keyList = await sandbox.listSshKeys()
    assert.equal(keyList.items[0].fingerprint, 'SHA256:testkeyfingerprint')
    assert.deepEqual(keyList.gateway, { host: 'ssh.example.test', port: 2222 })

    assert.deepEqual(await sandbox.revokeSshKey('sshkey_1'), { revoked: true })
    assert.deepEqual(await sandbox.revokeAllSshKeys(), { revoked: 1 })

    await assert.rejects(sandbox.createSshToken({ ttlSeconds: 1 }), /too small|>=60|greater/i)
    assert.equal(calls.length, 8)
    assert.deepEqual(calls.map((call) => [call.method, call.url]), [
      ['POST', '/api/v1/sandboxes/sbx_ssh/ssh-tokens'],
      ['GET', '/api/v1/sandboxes/sbx_ssh/ssh-tokens'],
      ['DELETE', '/api/v1/sandboxes/sbx_ssh/ssh-tokens/sshtok_1'],
      ['DELETE', '/api/v1/sandboxes/sbx_ssh/ssh-tokens'],
      ['POST', '/api/v1/sandboxes/sbx_ssh/ssh-keys'],
      ['GET', '/api/v1/sandboxes/sbx_ssh/ssh-keys'],
      ['DELETE', '/api/v1/sandboxes/sbx_ssh/ssh-keys/sshkey_1'],
      ['DELETE', '/api/v1/sandboxes/sbx_ssh/ssh-keys'],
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

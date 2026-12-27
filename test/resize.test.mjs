import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { after, before, test } from 'node:test'
import {
  CorevelosApiError,
  CorevelosContractError,
  Sandbox,
} from '../dist/index.js'
import { Sandbox as E2bSandbox } from '../dist/e2b/index.js'

const API_KEY = 'dummy-key'
let server
let baseUrl = ''
const recorded = []

function send(response, status, body) {
  response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body))
}

function error(response, status, code, message) {
  send(response, status, { error: { code, message } })
}

async function readJson(request) {
  const chunks = []
  for await (const chunk of request) chunks.push(chunk)
  const text = Buffer.concat(chunks).toString('utf8')
  return text.length === 0 ? undefined : JSON.parse(text)
}

before(async () => {
  server = createServer(async (request, response) => {
    const url = new URL(request.url, 'http://127.0.0.1')
    const body = await readJson(request)
    const match = /^\/api\/v1\/sandboxes\/([^/]+)\/resize$/.exec(url.pathname)
    if (match !== null && request.method === 'POST') {
      const sandboxId = decodeURIComponent(match[1])
      recorded.push({
        method: request.method,
        path: url.pathname,
        body,
        authorization: request.headers.authorization,
        clientTag: request.headers['x-corevelos-client'],
      })
      if (sandboxId === 'sbx-missing') {
        error(response, 404, 'sandbox_not_found', 'Sandbox not found.')
      } else if (sandboxId === 'sbx-paused') {
        error(response, 409, 'sandbox_paused', 'Sandbox is paused and cannot be resized.')
      } else if (sandboxId === 'sbx-busy') {
        error(response, 409, 'sandbox_busy', 'Sandbox is busy and cannot be resized.')
      } else if (sandboxId === 'sbx-capacity') {
        error(response, 409, 'capacity_exhausted', 'Requested allocation exceeds host capacity.')
      } else if (sandboxId === 'sbx-unsupported') {
        error(response, 503, 'resize_unsupported', 'Runtime does not support live resize.')
      } else if (sandboxId === 'sbx-ceiling') {
        error(response, 400, 'validation_error', 'Requested CPU exceeds the template ceiling.')
      } else if (sandboxId === 'sbx-drift') {
        send(response, 200, { sandboxId: 'sbx-drift', cpuCount: 4 })
      } else {
        send(response, 200, {
          sandboxId,
          cpuCount: body.cpu === undefined ? 2 : body.cpu / 1000,
          memoryMB: body.memory === undefined ? 2048 : body.memory,
        })
      }
      return
    }
    error(response, 404, 'not_found', 'Route not found.')
  }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  baseUrl = `http://127.0.0.1:${server.address().port}`
})

after(async () => {
  server.closeAllConnections()
  await new Promise((resolve) => server.close(resolve))
})

function sandboxFor(sandboxId) {
  return Sandbox.connect(sandboxId, { apiBaseUrl: baseUrl, apiKey: API_KEY })
}

test('resizes with full and partial bodies and validates the response', async () => {
  const sandbox = sandboxFor('sbx/full')
  const expectedPath = '/api/v1/sandboxes/sbx%2Ffull/resize'

  const full = await sandbox.resize({ cpu: 4000, memory: 8192 })
  assert.deepEqual(full, { sandboxId: 'sbx/full', cpuCount: 4, memoryMB: 8192 })
  assert.deepEqual(recorded.at(-1), {
    method: 'POST',
    path: expectedPath,
    body: { cpu: 4000, memory: 8192 },
    authorization: `Bearer ${API_KEY}`,
    clientTag: 'corevelos-sdk-ts/1.10.0',
  })

  const cpuOnly = await sandbox.resize({ cpu: 2000 })
  assert.deepEqual(cpuOnly, { sandboxId: 'sbx/full', cpuCount: 2, memoryMB: 2048 })
  assert.deepEqual(recorded.at(-1).body, { cpu: 2000 })
  assert.equal(recorded.at(-1).path, expectedPath)

  const memoryOnly = await sandbox.resize({ memory: 16384 })
  assert.deepEqual(memoryOnly, { sandboxId: 'sbx/full', cpuCount: 2, memoryMB: 16384 })
  assert.deepEqual(recorded.at(-1).body, { memory: 16384 })
  assert.equal(recorded.at(-1).path, expectedPath)

  // The E2B facade extends the core Sandbox, so live resize is inherited.
  assert.equal(typeof E2bSandbox.prototype.resize, 'function')
})

test('rejects invalid resize targets before sending a request', async () => {
  const sandbox = sandboxFor('sbx-invalid')
  const sentBefore = recorded.length

  await assert.rejects(() => sandbox.resize(), /Specify cpu and\/or memory/)
  await assert.rejects(() => sandbox.resize({ cpu: 1500 }), /whole vCPU multiple/)
  await assert.rejects(() => sandbox.resize({ cpu: 99_000 }))
  await assert.rejects(() => sandbox.resize({ memory: 200 }), /128 MiB multiple/)
  await assert.rejects(() => sandbox.resize({ memory: 64 }))
  await assert.rejects(() => sandbox.resize({ cpu: 2000, extra: true }))

  assert.equal(recorded.length, sentBefore)
})

test('maps resize HTTP errors and rejects drifted success responses', async () => {
  await assert.rejects(
    () => sandboxFor('sbx-ceiling').resize({ cpu: 32000 }),
    (error) =>
      error instanceof CorevelosApiError &&
      error.status === 400 &&
      error.code === 'validation_error' &&
      error.message === 'Requested CPU exceeds the template ceiling.',
  )
  await assert.rejects(
    () => sandboxFor('sbx-missing').resize({ cpu: 2000 }),
    (error) =>
      error instanceof CorevelosApiError &&
      error.status === 404 &&
      error.code === 'sandbox_not_found',
  )
  await assert.rejects(
    () => sandboxFor('sbx-paused').resize({ cpu: 2000 }),
    (error) =>
      error instanceof CorevelosApiError &&
      error.status === 409 &&
      error.code === 'sandbox_paused' &&
      error.message === 'Sandbox is paused and cannot be resized.',
  )
  await assert.rejects(
    () => sandboxFor('sbx-busy').resize({ memory: 4096 }),
    (error) =>
      error instanceof CorevelosApiError &&
      error.status === 409 &&
      error.code === 'sandbox_busy',
  )
  await assert.rejects(
    () => sandboxFor('sbx-capacity').resize({ cpu: 2000 }),
    (error) =>
      error instanceof CorevelosApiError &&
      error.status === 409 &&
      error.code === 'capacity_exhausted',
  )
  await assert.rejects(
    () => sandboxFor('sbx-unsupported').resize({ memory: 4096 }),
    (error) =>
      error instanceof CorevelosApiError &&
      error.status === 503 &&
      error.code === 'resize_unsupported',
  )
  await assert.rejects(
    () => sandboxFor('sbx-drift').resize({ cpu: 2000 }),
    (error) =>
      error instanceof CorevelosContractError &&
      error.issues.some((issue) => issue.path.map(String).includes('memoryMB')),
  )
})

import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { after, before, test } from 'node:test'
import { Ci, CorevelosApiError, CorevelosClient } from '../dist/index.js'

const NOW = '2026-12-26T00:00:00.000Z'
const JOB_ID = '9000000000000000001'
const INSTALLATION_ID = 4201
const REPOSITORY = 'acme/app'
const REASON = 'Runner label is not a Corevelos CI label.'
const SESSION_TOKEN = 'session-token'
const API_KEY = 'dummy-key'

const job = {
  jobId: JOB_ID,
  installationId: INSTALLATION_ID,
  accountLogin: 'acme-org',
  repository: REPOSITORY,
  repositoryPrivate: true,
  runId: '9001',
  runAttempt: 1,
  workflowName: 'CI',
  jobName: 'unit-test',
  headBranch: 'main',
  headSha: 'deadbeef',
  htmlUrl: null,
  labels: ['corevelos', 'corevelos-small'],
  size: 'small',
  snapshotRef: null,
  debug: false,
  status: 'refused',
  conclusion: null,
  reasonCode: 'unknown_label',
  reason: REASON,
  runnerName: null,
  templateRef: null,
  sandboxId: null,
  queuedAt: NOW,
  provisioningAt: null,
  startedAt: null,
  completedAt: NOW,
  debugUntil: null,
  cleanupAt: null,
  createdAt: NOW,
  updatedAt: NOW,
  waitMs: 0,
  durationMs: 0,
}

const detail = {
  ...job,
  events: [
    {
      id: 1,
      type: 'refused',
      fromState: null,
      toState: 'refused',
      reasonCode: 'unknown_label',
      message: REASON,
      createdAt: NOW,
    },
  ],
}

const installation = {
  installationId: INSTALLATION_ID,
  accountLogin: 'acme-org',
  accountType: 'Organization',
  avatarUrl: null,
  suspended: false,
  repositoryCount: 1,
  projectId: null,
  connectedAt: NOW,
}

const runner = {
  templateReference: 'corevelos-test-template',
  templateAvailable: true,
  templateError: null,
  runnerVersion: '2.339.1',
  sizes: [
    { id: 'small', label: 'corevelos-small', aliases: ['corevelos-small'], cpuMilli: 2000, memoryMiB: 4096, enabled: true },
    { id: 'medium', label: 'corevelos-medium', aliases: ['corevelos-medium'], cpuMilli: 4000, memoryMiB: 8192, enabled: true },
    { id: 'large', label: 'corevelos-large', aliases: ['corevelos-large'], cpuMilli: 8000, memoryMiB: 16384, enabled: false },
    { id: 'xlarge', label: 'corevelos-xlarge', aliases: ['corevelos-xlarge'], cpuMilli: 16000, memoryMiB: 32768, enabled: false },
  ],
  maxConcurrentJobs: 2,
  maxQueuedJobs: 10,
  maxJobSeconds: 3600,
  debugRetentionSeconds: 1800,
}

const stats = {
  active: 0,
  queued: 0,
  provisioning: 0,
  running: 0,
  succeededLast7Days: 0,
  failedLast7Days: 0,
  refusedLast7Days: 1,
}

const logs = {
  jobId: JOB_ID,
  available: false,
  logs: '',
  truncated: false,
  byteLength: 0,
  reason: 'Runner was not provisioned; no GitHub Actions logs exist.',
}

let server
let baseUrl = ''
let installations = []
let settings = {
  allowPublicRepos: false,
  allowAnyonePublicRepos: false,
  publicRepoUsers: [],
  updatedAt: null,
}
const seenTags = []
const seenAuth = []

function state() {
  return {
    settings: { ...settings, publicRepoUsers: [...settings.publicRepoUsers] },
    canManage: true,
  }
}

function overview() {
  return {
    configured: true,
    githubAppSlug: 'corevelos-ci-test',
    installations: installations.map((item) => ({ ...item })),
    runner,
    publicRepos: state(),
    canManage: true,
    stats,
    recentJobs: [job],
  }
}

function send(response, status, body) {
  if (body === undefined) {
    response.writeHead(status).end()
    return
  }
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
    const token = (request.headers.authorization ?? '').replace(/^Bearer /, '')
    const session = token === SESSION_TOKEN
    seenTags.push(request.headers['x-corevelos-client'], request.headers['user-agent'])
    seenAuth.push(token)
    const body = await readJson(request)

    if (url.pathname === '/api/v1/ci' && request.method === 'GET') {
      send(response, 200, overview())
      return
    }
    if (url.pathname === '/api/v1/ci/jobs' && request.method === 'GET') {
      const status = url.searchParams.get('status') ?? 'all'
      const repository = url.searchParams.get('repository')
      const limit = Number(url.searchParams.get('limit') ?? 50)
      const offset = Number(url.searchParams.get('offset') ?? 0)
      const matches = status === 'active' ? [] : status === 'all' || status === 'refused' ? [job] : []
      const filtered = repository === undefined ? matches : matches.filter((item) => item.repository === repository)
      send(response, 200, { jobs: filtered.slice(offset, offset + limit), total: filtered.length, limit, offset })
      return
    }
    const logsMatch = /^\/api\/v1\/ci\/jobs\/([^/]+)\/logs$/.exec(url.pathname)
    if (logsMatch !== null && request.method === 'GET') {
      if (logsMatch[1] === JOB_ID) send(response, 200, logs)
      else error(response, 404, 'not_found', 'CI job not found.')
      return
    }
    const jobMatch = /^\/api\/v1\/ci\/jobs\/([^/]+)$/.exec(url.pathname)
    if (jobMatch !== null && request.method === 'GET') {
      if (jobMatch[1] === JOB_ID) send(response, 200, detail)
      else error(response, 404, 'not_found', 'CI job not found.')
      return
    }
    if (url.pathname === '/api/v1/ci/public' && request.method === 'GET') {
      send(response, 200, state())
      return
    }
    if (url.pathname === '/api/v1/ci/public' && request.method === 'PUT') {
      if (!session) {
        error(response, 403, 'forbidden', 'Interactive workspace session required.')
        return
      }
      settings = {
        allowPublicRepos: body.allowPublicRepos ?? settings.allowPublicRepos,
        allowAnyonePublicRepos: body.allowAnyonePublicRepos ?? settings.allowAnyonePublicRepos,
        publicRepoUsers: body.publicRepoUsers ?? settings.publicRepoUsers,
        updatedAt: NOW,
      }
      send(response, 200, state())
      return
    }
    if (url.pathname === '/api/v1/ci/github/connect' && request.method === 'POST') {
      if (!session) {
        error(response, 403, 'forbidden', 'Interactive workspace session required.')
        return
      }
      installations = [installation]
      send(response, 200, {
        url: 'https://github.com/apps/corevelos-ci-test/installations/new?state=test-state',
      })
      return
    }
    const disconnectMatch = /^\/api\/v1\/ci\/github\/installations\/(\d+)$/.exec(url.pathname)
    if (disconnectMatch !== null && request.method === 'DELETE') {
      if (!session) {
        error(response, 403, 'forbidden', 'Interactive workspace session required.')
        return
      }
      const id = Number(disconnectMatch[1])
      const beforeCount = installations.length
      installations = installations.filter((item) => item.installationId !== id)
      if (beforeCount === installations.length) {
        error(response, 404, 'not_found', 'CI GitHub App installation not found.')
        return
      }
      send(response, 200, { disconnected: true })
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

function keyCi() {
  return new Ci(new CorevelosClient({ apiBaseUrl: baseUrl, apiKey: API_KEY }))
}

function sessionCi() {
  return new Ci(new CorevelosClient({ apiBaseUrl: baseUrl, apiKey: SESSION_TOKEN }))
}

test('supports 1.7.0 Cloud CI runners reads and sends corevelos-sdk-ts/1.10.0 headers', async () => {
  const ci = keyCi()

  const info = await ci.overview()
  assert.equal(info.configured, true)
  assert.equal(info.githubAppSlug, 'corevelos-ci-test')
  assert.deepEqual(info.installations, [])
  assert.equal(info.publicRepos.settings.allowPublicRepos, false)
  assert.equal(info.publicRepos.settings.allowAnyonePublicRepos, false)
  assert.deepEqual(info.publicRepos.settings.publicRepoUsers, [])
  assert.equal(info.runner.templateReference, 'corevelos-test-template')
  assert.equal(info.runner.templateAvailable, true)
  assert.ok(info.runner.sizes.some((size) => size.id === 'small' && size.enabled))
  assert.equal(info.runner.maxConcurrentJobs, 2)
  assert.equal(info.stats.active, 0)
  assert.equal(info.stats.refusedLast7Days, 1)
  assert.deepEqual(info.recentJobs.map((item) => item.jobId), [JOB_ID])
  assert.equal(info.recentJobs[0].reasonCode, 'unknown_label')

  const settings = await ci.publicSettings()
  assert.equal(settings.settings.allowPublicRepos, false)
  assert.equal(settings.canManage, true)

  const listed = await ci.jobs({ status: 'refused', repository: REPOSITORY, limit: 10, offset: 0 })
  assert.equal(listed.total, 1)
  assert.equal(listed.limit, 10)
  assert.equal(listed.offset, 0)
  assert.equal(listed.jobs.length, 1)
  assert.equal(listed.jobs[0].jobId, JOB_ID)
  assert.equal(listed.jobs[0].status, 'refused')
  assert.equal(listed.jobs[0].reasonCode, 'unknown_label')

  const active = await ci.jobs({ status: 'active' })
  assert.equal(active.total, 0)
  assert.deepEqual(active.jobs, [])

  const infoDetail = await ci.job(JOB_ID)
  assert.equal(infoDetail.jobId, JOB_ID)
  assert.equal(infoDetail.installationId, INSTALLATION_ID)
  assert.equal(infoDetail.accountLogin, 'acme-org')
  assert.equal(infoDetail.repository, REPOSITORY)
  assert.equal(infoDetail.jobName, 'unit-test')
  assert.equal(infoDetail.size, 'small')
  assert.deepEqual(infoDetail.labels, ['corevelos', 'corevelos-small'])
  assert.equal(infoDetail.events.length, 1)
  assert.equal(infoDetail.events[0].type, 'refused')
  assert.equal(infoDetail.events[0].toState, 'refused')
  assert.equal(infoDetail.events[0].reasonCode, 'unknown_label')

  const jobLogs = await ci.logs(JOB_ID)
  assert.equal(jobLogs.jobId, JOB_ID)
  assert.equal(jobLogs.available, false)
  assert.equal(typeof jobLogs.reason, 'string')
  assert.ok(jobLogs.reason.length > 0)

  await assert.rejects(
    () => ci.job('9999999999999999999'),
    (error) => error instanceof CorevelosApiError && error.status === 404,
  )
  await assert.rejects(
    () => ci.logs('9999999999999999999'),
    (error) => error instanceof CorevelosApiError && error.status === 404,
  )

  assert.ok(seenTags.length > 0)
  assert.ok(seenTags.every((tag) => tag === 'corevelos-sdk-ts/1.10.0'))
  assert.ok(seenAuth.includes(API_KEY))
})

test('requires an interactive session for CI public-settings updates and GitHub connect/disconnect', async () => {
  const key = keyCi()
  const forbidden = (error) =>
    error instanceof CorevelosApiError && error.status === 403 && error.code === 'forbidden'

  await assert.rejects(() => key.updatePublicSettings({ allowPublicRepos: true }), forbidden)
  await assert.rejects(() => key.connectGithub(), forbidden)
  await assert.rejects(() => key.disconnectGithub(INSTALLATION_ID), forbidden)

  const session = sessionCi()
  const updated = await session.updatePublicSettings({
    allowPublicRepos: true,
    allowAnyonePublicRepos: false,
    publicRepoUsers: ['octocat', 'hubot'],
  })
  assert.equal(updated.settings.allowPublicRepos, true)
  assert.equal(updated.settings.allowAnyonePublicRepos, false)
  assert.deepEqual(updated.settings.publicRepoUsers, ['octocat', 'hubot'])
  assert.ok(updated.settings.updatedAt !== null)

  const readBack = await key.publicSettings()
  assert.equal(readBack.settings.allowPublicRepos, true)
  assert.deepEqual(readBack.settings.publicRepoUsers, ['octocat', 'hubot'])

  const connected = await session.connectGithub()
  const url = new URL(connected.url)
  assert.equal(url.origin, 'https://github.com')
  assert.equal(url.pathname, '/apps/corevelos-ci-test/installations/new')
  assert.ok(url.searchParams.get('state'))

  const withInstall = await key.overview()
  assert.equal(withInstall.installations.length, 1)
  assert.equal(withInstall.installations[0].installationId, INSTALLATION_ID)
  assert.equal(withInstall.installations[0].accountLogin, 'acme-org')

  const disconnected = await session.disconnectGithub(INSTALLATION_ID)
  assert.equal(disconnected.disconnected, true)
  const afterDisconnect = await key.overview()
  assert.deepEqual(afterDisconnect.installations, [])

  await assert.rejects(
    () => session.disconnectGithub(INSTALLATION_ID),
    (error) => error instanceof CorevelosApiError && error.status === 404,
  )
  assert.ok(seenTags.some((tag) => tag === 'corevelos-sdk-ts/1.10.0'))
})

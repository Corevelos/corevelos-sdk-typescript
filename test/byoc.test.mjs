import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { test } from 'node:test'
import { Byoc, CorevelosClient } from '../dist/index.js'

test('supports 1.5.0 Self-Serve BYOC Nodes surface and sends corevelos-sdk-ts/1.10.0 header', async () => {
  const now = '2026-12-19T00:00:00.000Z'
  const pricingConfig = {
    currency: 'USD',
    bands: [
      { id: 'xs', label: 'XS', maxVcpuThreads: 4, maxRamGib: 16, monthlyMicros: 5_000_000 },
      { id: 'small', label: 'Small', maxVcpuThreads: 8, maxRamGib: 32, monthlyMicros: 10_000_000 },
      { id: 'medium', label: 'Medium', maxVcpuThreads: 32, maxRamGib: 128, monthlyMicros: 30_000_000 },
      { id: 'large', label: 'Large', maxVcpuThreads: 128, maxRamGib: 512, monthlyMicros: 90_000_000 },
    ],
    overflowUnitVcpuThreads: 128,
    overflowUnitRamGib: 512,
    overflowUnitMonthlyMicros: 90_000_000,
    freeSlotsPerOrg: 1,
    freeEligibleBands: ['xs'],
    freeRequiresCard: true,
    volumeTiers: [{ minNodeSlot: 1, maxNodeSlot: 10, discountPct: 0, label: 'Nodes 1–10' }],
    includedExtras: {
      unlimitedVmsPerNode: true,
      perSecondChargeMicros: 0,
      storageExtraMicros: 0,
      egressExtraMicros: 0,
      pausedExtraMicros: 0,
    },
  }
  const invoice = {
    id: 'byoc_inv_1',
    subjectId: 'org_1',
    billingMonth: '2026-12',
    currency: 'USD',
    status: 'draft',
    isLivePreview: true,
    daysInMonth: 31,
    cardOnFile: true,
    freeNodeId: 'node_1',
    enterpriseDiscountPct: null,
    grossMicros: 5_000_000,
    discountMicros: 5_000_000,
    netMicros: 0,
    lines: [],
    finalizedAt: null,
    paidAt: null,
    createdAt: now,
    updatedAt: now,
  }
  const node = {
    id: 'node_1',
    subjectId: 'org_1',
    name: 'hetzner-eu-1',
    cloudProvider: 'hetzner',
    regionLabel: 'fsn1',
    status: 'online',
    tunnelConnected: true,
    draining: false,
    connectedAt: now,
    lastHeartbeatAt: now,
    disconnectedAt: null,
    removedAt: null,
    hardware: {
      vcpuThreads: 4,
      ramBytes: 16 * 1024 ** 3,
      ramGib: 16,
      diskTotalBytes: 100 * 1024 ** 3,
      diskFreeBytes: 80 * 1024 ** 3,
      cpuModel: 'AMD EPYC',
      arch: 'x86_64',
      kernelRelease: '6.8.0',
      osPrettyName: 'Ubuntu 24.04',
      hostname: 'hetzner-eu-1',
      kvmAvailable: true,
      pvmDetected: false,
    },
    runtime: {
      healthy: true,
      runtimeVersion: 'v0.9.0',
      agentVersion: '1.0.0',
      activeSandboxes: 1,
      cpuUsedPct: 5,
      ramUsedPct: 20,
      xfsReady: true,
    },
    pricing: {
      band: 'xs',
      bandLabel: 'XS',
      multiplier: 1,
      monthlyRateMicros: 5_000_000,
      effectiveMonthlyMicros: 0,
      currentMonthConnectedDays: 19,
      currentMonthDaysInMonth: 31,
      currentMonthGrossMicros: 3_064_516,
      currentMonthDiscountMicros: 3_064_516,
      currentMonthNetMicros: 0,
      paidSlot: null,
      isFreeTier: true,
      discountPct: 100,
      discountSource: 'free_tier',
      pendingReband: null,
    },
    labels: { env: 'prod' },
    createdAt: now,
    updatedAt: now,
  }
  const sandbox = {
    sandboxId: 'sbx_byoc_1',
    subjectId: 'org_1',
    ownerSub: 'user_1',
    projectId: null,
    nodeId: 'node_1',
    nodeName: 'hetzner-eu-1',
    templateId: 'base',
    state: 'running',
    cpuMilli: 2000,
    memoryMb: 1024,
    rootfsSize: '10Gi',
    exposure: 'restricted',
    metadata: {},
    startedAt: now,
    endAt: null,
    pausedAt: null,
    terminatedAt: null,
  }
  const seenClientTags = []
  const fixture = createServer(async (req, res) => {
    seenClientTags.push(req.headers['x-corevelos-client'])
    const chunks = []
    for await (const c of req) chunks.push(c)
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : null
    const send = (status, data) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(data))

    if (req.url === '/api/v1/byoc/summary' && req.method === 'GET') {
      send(200, {
        subjectId: 'org_1',
        enabled: true,
        eligibility: {
          eligible: true,
          reason: 'eligible',
          minLifetimePaidMicros: 20_000_000,
          lifetimePaidMicros: 25_000_000,
          remainingMicros: 0,
          paidBalanceMicros: 25_000_000,
          effectiveTierId: 'starter',
          unlockedVia: 'paid_credits',
        },
        billingSettings: {
          subjectId: 'org_1',
          cardOnFile: true,
          cardBrand: 'visa',
          cardLast4: '4242',
          cardVerifiedAt: now,
          cardVerificationSource: 'billing',
          enterpriseDiscountPct: null,
          enterpriseNotes: null,
          freeSlotAvailable: false,
          freeSlotNodeId: 'node_1',
          updatedAt: now,
        },
        pricingConfig,
        counts: {
          totalNodes: 1,
          onlineNodes: 1,
          offlineNodes: 0,
          drainingNodes: 0,
          disconnectedNodes: 0,
          activeSandboxes: 1,
          totalVcpuThreads: 4,
          totalRamGib: 16,
        },
        currentMonthInvoice: invoice,
      })
    } else if (req.url?.startsWith('/api/v1/byoc/pricing') && req.method === 'GET') {
      send(200, {
        config: pricingConfig,
        classification: {
          vcpuThreads: 9,
          ramGib: 32,
          vcpuBand: 'medium',
          ramBand: 'small',
          band: 'medium',
          bandLabel: 'Medium',
          multiplier: 1,
          monthlyMicros: 30_000_000,
          freeEligible: false,
        },
        proratedMicros: 15_000_000,
        connectedDays: 15,
        daysInMonth: 30,
        estimatedEffectiveMonthlyMicros: 30_000_000,
        estimatedDiscountPct: 0,
        estimatedDiscountSource: 'none',
        wouldQualifyForFreeSlot: false,
        cardOnFile: true,
        enterpriseDiscountPct: null,
        nextPaidSlot: 1,
      })
    } else if (req.url === '/api/v1/byoc/enrollment-tokens' && req.method === 'POST') {
      send(201, {
        enrollment: {
          id: 'tok_1',
          subjectId: 'org_1',
          nodeName: body.nodeName ?? null,
          cloudProvider: body.cloudProvider,
          regionLabel: body.regionLabel ?? '',
          labels: body.labels ?? {},
          tokenPrefix: 'cvbyoc_abc',
          expiresAt: now,
          usedAt: null,
          revokedAt: null,
          nodeId: null,
          createdAt: now,
        },
        bootstrapToken: 'cvbyoc_bootstrap_token_value',
        installCommand: 'curl -fsSL https://api.corevelos.com/api/v1/byoc/agent/install.sh | sudo sh',
        agentRunCommand: 'corevelos-byoc-agent --token cvbyoc_bootstrap_token_value',
        installScriptUrl: 'https://api.corevelos.com/api/v1/byoc/agent/install.sh',
        apiBaseUrl: 'https://api.corevelos.com',
        kvmRequirements: {
          mode: 'standard_kvm_only',
          pvmSupported: false,
          requiresDevKvm: true,
          supportedArchitectures: ['x86_64', 'aarch64'],
          minKernelVersion: '5.15',
          recommendedStorageFs: 'xfs',
        },
      })
    } else if (req.url === '/api/v1/byoc/nodes' && req.method === 'GET') {
      send(200, { items: [node] })
    } else if (req.url === '/api/v1/byoc/nodes/node_1' && req.method === 'GET') {
      send(200, { node, dailyActivity: [], events: [], sandboxes: [sandbox] })
    } else if (req.url === '/api/v1/byoc/nodes/node_1' && req.method === 'PATCH') {
      send(200, { ...node, draining: Boolean(body.draining) })
    } else if (req.url === '/api/v1/byoc/nodes/node_1/disconnect' && req.method === 'POST') {
      send(200, { ...node, status: 'disconnected', tunnelConnected: false })
    } else if (req.url === '/api/v1/byoc/invoices' && req.method === 'GET') {
      send(200, { items: [invoice] })
    } else if (req.url === '/api/v1/byoc/sandboxes' && req.method === 'POST') {
      send(201, sandbox)
    } else if (req.url === '/api/v1/byoc/sandboxes/sbx_byoc_1/commands/run' && req.method === 'POST') {
      send(200, { exitCode: 0, stdout: `ran:${body.command}\n`, stderr: '', durationMs: 4 })
    } else if (req.url === '/api/v1/byoc/sandboxes/sbx_byoc_1/files/write' && req.method === 'POST') {
      send(200, { path: body.path, bytesWritten: Buffer.byteLength(body.content) })
    } else if (req.url === '/api/v1/byoc/sandboxes/sbx_byoc_1/files/read' && req.method === 'POST') {
      send(200, { path: body.path, content: 'hello-byoc' })
    } else if (req.url === '/api/v1/byoc/sandboxes/sbx_byoc_1/pause' && req.method === 'POST') {
      send(200, { ...sandbox, state: 'paused' })
    } else if (req.url === '/api/v1/byoc/sandboxes/sbx_byoc_1/resume' && req.method === 'POST') {
      send(200, { ...sandbox, state: 'running' })
    } else if (req.url === '/api/v1/byoc/sandboxes/sbx_byoc_1' && req.method === 'DELETE') {
      send(200, { sandboxId: 'sbx_byoc_1', killed: true })
    } else {
      res.writeHead(404).end()
    }
  }).listen(0, '127.0.0.1')
  await once(fixture, 'listening')
  try {
    const client = new CorevelosClient({ apiBaseUrl: 'http://127.0.0.1:' + fixture.address().port, apiKey: 'dummy-token' })
    const byoc = new Byoc(client)

    const sum = await byoc.summary()
    assert.equal(sum.eligibility.eligible, true)
    assert.deepEqual(sum.pricingConfig.freeEligibleBands, ['xs'])

    const preview = await byoc.pricingPreview({ vcpu: 9, ramGib: 32, connectedDays: 15, daysInMonth: 30 })
    assert.equal(preview.classification.band, 'medium')
    assert.equal(preview.proratedMicros, 15_000_000)

    const tok = await byoc.createEnrollmentToken({ cloudProvider: 'hetzner', nodeName: 'hetzner-eu-1' })
    assert.equal(tok.enrollment.id, 'tok_1')

    assert.equal((await byoc.listNodes()).items[0]?.id, 'node_1')
    assert.equal((await byoc.getNode('node_1')).node.pricing.isFreeTier, true)
    assert.equal((await byoc.updateNode('node_1', { draining: true })).draining, true)
    assert.equal((await byoc.listInvoices()).items[0]?.billingMonth, '2026-12')

    const sb = await byoc.createSandbox({ nodeId: 'node_1', template: 'base' })
    assert.equal(sb.sandboxId, 'sbx_byoc_1')
    assert.equal((await byoc.runCommand(sb.sandboxId, { command: 'whoami' })).stdout, 'ran:whoami\n')
    assert.equal((await byoc.writeFile(sb.sandboxId, '/workspace/a.txt', 'hello-byoc')).bytesWritten, 10)
    assert.equal((await byoc.readFile(sb.sandboxId, '/workspace/a.txt')).content, 'hello-byoc')
    assert.equal((await byoc.pauseSandbox(sb.sandboxId)).state, 'paused')
    assert.equal((await byoc.resumeSandbox(sb.sandboxId)).state, 'running')
    assert.equal((await byoc.killSandbox(sb.sandboxId)).killed, true)
    assert.equal((await byoc.disconnectNode('node_1')).status, 'disconnected')

    assert.ok(seenClientTags.length >= 12)
    assert.ok(seenClientTags.every((t) => t === 'corevelos-sdk-ts/1.10.0'))
  } finally {
    fixture.closeAllConnections()
    await new Promise((resolve) => fixture.close(resolve))
  }
})

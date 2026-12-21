const { test } = require('node:test')
const assert = require('node:assert/strict')
const {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
  readFileSync,
} = require('node:fs')
const { join } = require('node:path')
const { tmpdir } = require('node:os')
const { spawnSync } = require('node:child_process')
const { route } = require('./performance-budget.cjs')

// Test only the manifest switch in a disposable workspace, never the installed builds.
test('promotion checks raw results and rollback restores the last accepted version', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'oak-release-test-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const store = join(root, 'apps/editor/build')
  const scripts = join(root, 'scripts')
  const records = join(root, 'records')
  mkdirSync(scripts)
  const save = (path, data) => writeFileSync(path, JSON.stringify(data))
  for (const file of ['release-local.mjs', 'performance-budget.cjs'])
    copyFileSync(join(__dirname, file), join(scripts, file))
  writeFileSync(join(scripts, 'check-runtime-models.mjs'), '// asset checks run separately')
  const { platform } = process
  const release = 'oak-test',
    buildId = 'candidate',
    graphHash = 'fixture'
  for (const name of [release, 'oak-stable']) {
    mkdirSync(join(store, name), { recursive: true })
    writeFileSync(join(store, name, 'BUILD_ID'), name === release ? buildId : 'stable')
  }
  const active = join(store, 'active.json')
  save(active, { current: 'oak-stable' })
  save(join(store, 'candidate.json'), { release, id: buildId })
  const menu = Array.from({ length: 5 }, () => ({ metrics: { max: 23 } }))
  const runs = ['menu', 'round-1', 'round-2', 'round-3'].map((label, index) => ({
    label,
    runId: String(index),
    menu: index === 0 ? menu : undefined,
  }))
  const steps = route.split(' ').map((k) => ({ k, max: 16, n: 22 }))
  const orbit = {
    n: 1200,
    clay: true,
    shading: 'rendered',
    samples: 4,
    pixels: [1920, 1080],
    hz: 60,
    p95: 16.7,
    max: 16.8,
    over25: 0,
  }
  const data = {
    platform,
    build: release,
    buildId,
    graphHash,
    errors: [],
    marks: { visible: 1100, settled: 1300 },
    steps,
    orbit,
  }
  for (const run of runs) {
    mkdirSync(join(records, run.label), { recursive: true })
    save(join(records, run.label, 'load.json'), { ...data, ...run })
  }
  save(join(records, 'summary.json'), {
    mode: 'release',
    release,
    buildId,
    graphHash,
    platform,
    saved: 2,
    issues: [],
    runs,
  })
  const invoke = (action) =>
    spawnSync(process.execPath, [join(scripts, 'release-local.mjs'), action, records], {
      cwd: root,
      encoding: 'utf8',
    })
  const current = () => JSON.parse(readFileSync(active, 'utf8')).current
  const file = join(records, 'round-3', 'load.json')
  save(file, { ...data, ...runs[3], orbit: { ...orbit, max: 55 } })
  assert.match(invoke('promote').stderr, /最长间隔/)
  assert.equal(current(), 'oak-stable')
  save(file, { ...data, ...runs[3] })
  assert.equal(invoke('promote').status, 0)
  assert.equal(current(), release)
  assert.equal(invoke('rollback').status, 0)
  assert.equal(current(), 'oak-stable')
})

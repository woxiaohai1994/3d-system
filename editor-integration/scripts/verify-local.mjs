import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { SqliteSceneStore } from '../packages/mcp/dist/storage/index.js'
import budget from './performance-budget.cjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const app = join(root, 'apps/editor')
const read = (path) => JSON.parse(readFileSync(path, 'utf8'))
const { release, id: buildId } = read(join(app, 'build/candidate.json'))
const [source, destination, mode = 'release'] = process.argv.slice(2)
assert(
  source && destination && ['regression', 'release'].includes(mode),
  '需要指定场景 JSON、输出目录和验收档位',
)
const fixture = read(source)
const out = resolve(destination)
mkdirSync(out, { recursive: true })
const data = mkdtempSync(join(tmpdir(), 'oak-playtest-'))
const databasePath = join(data, 'test.db')
let server
const issues = []
try {
  const store = new SqliteSceneStore({ databasePath })
  const { id, graphHash } = await store.save({ name: '性能验收', graph: fixture.graph })
  store.close()
  assert.equal(graphHash, fixture.graphHash)
  const socket = createServer()
  socket.listen(0, '127.0.0.1')
  await once(socket, 'listening')
  const { port } = socket.address()
  await new Promise((done) => socket.close(done))
  const base = 'http://127.0.0.1:' + port
  const env = {
    ...process.env,
    PASCAL_DATA_DIR: data,
    PASCAL_DB_PATH: databasePath,
    OAK_LOCAL_RELEASE: release,
    NEXT_TELEMETRY_DISABLED: '1',
    NODE_ENV: 'production',
  }
  const start = performance.now()
  server = spawn(
    process.execPath,
    [
      join(root, 'node_modules/next/dist/bin/next'),
      'start',
      '--hostname',
      '127.0.0.1',
      '--port',
      String(port),
    ],
    { env, cwd: app, stdio: 'inherit' },
  )
  while (!(await fetch(base + '/api/health').catch(() => null))?.ok) {
    assert(server.exitCode === null && performance.now() - start < 60000, '候选版本启动失败')
    await wait(100)
  }
  const serviceMs = Math.round(performance.now() - start)
  const url = base + '/api/scenes/' + id
  const load = async () => {
    const res = await fetch(url)
    assert(res.ok)
    return res.json()
  }
  const before = await load()
  assert.equal(before.graphHash, graphHash)
  const runs = []
  for (const label of ['menu', 'round-1', 'round-2', 'round-3']) {
    const menu = label === 'menu'
    const folder = join(out, label)
    const full = mode === 'release'
    const result = spawnSync(process.execPath, ['scripts/bench-editor.cjs', folder, id], {
      cwd: root,
      stdio: 'inherit',
      env: {
        ...env,
        BASE: base,
        MENU: menu ? '1' : '',
        ORBIT: menu ? '' : '1200',
        GATE: '',
        STEPS: budget.route,
        SWITCH: '1',
        WIDTH: full ? '2264' : '1500',
        HEIGHT: full ? '1080' : '950',
      },
    })
    assert.equal(result.status, 0, label + ' 功能或渲染失败')
    const r = read(join(folder, 'load.json'))
    assert.equal(r.buildId, buildId)
    assert.equal(r.graphHash, graphHash)
    if (menu) {
      for (const item of r.menu)
        if (!Number.isFinite(item.metrics.max) || item.metrics.max > (full ? 50 : 450))
          issues.push(item.name + ' ' + item.metrics.max + 'ms')
    } else {
      for (const issue of budget.checkPerformance(r, mode)) issues.push(label + ' ' + issue)
    }
    runs.push({
      label,
      runId: r.runId,
      marks: r.marks,
      glb: r.glb,
      menu: r.menu,
      orbit: r.orbit,
      steps: r.steps.map(({ k, max, first, sh, pipes, asyncPipes, batches, tri, count }) => ({
        k, max, first, sh, pipes, asyncPipes, batches, tri, count,
      })),
    })
  }
  const saved = await fetch(url, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', 'If-Match': '"' + before.version + '"' },
    body: JSON.stringify({ graph: before.graph }),
  })
  assert.equal(saved.status, 200)
  const after = await load()
  assert.equal(after.version, before.version + 1)
  assert.equal(after.graphHash, graphHash)
  writeFileSync(
    join(out, 'summary.json'),
    JSON.stringify(
      {
        mode,
        release,
        buildId,
        platform: process.platform,
        graphHash,
        serviceMs,
        runs,
        issues,
        saved: after.version,
      },
      null,
      2,
    ),
  )
  console.log('服务启动', serviceMs, 'ms，存档回读通过，未达标项', issues.length)
  if (issues.length) process.exitCode = 1
} finally {
  if (server && server.exitCode === null && server.signalCode === null) {
    const exited = once(server, 'exit')
    server.kill()
    await exited
  }
  rmSync(data, { recursive: true, force: true, maxRetries: 3 })
}

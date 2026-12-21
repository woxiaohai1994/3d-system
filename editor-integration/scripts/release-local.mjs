import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import budget from './performance-budget.cjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const build = join(root, 'apps/editor/build')
const active = join(build, 'active.json')
const read = (path) => JSON.parse(readFileSync(path, 'utf8'))
const previous = existsSync(active) ? read(active) : {}
const [mode, ...paths] = process.argv.slice(2)
const candidateFile = join(build, 'candidate.json')
if (mode !== 'rollback' && !existsSync(candidateFile))
  throw Error(
    '请先在 editor-integration 目录运行 node scripts/build-local.mjs 构建当前平台的测试版',
  )
const candidate = mode === 'rollback' ? null : read(candidateFile)
const release = mode === 'rollback' ? previous.previous : candidate.release
if (!release || !/^oak-[a-z0-9-]+$/.test(release)) throw Error('没有可用的本地版本')
const id = readFileSync(join(build, release, 'BUILD_ID'), 'utf8').trim()
if (candidate && candidate.id !== id) throw Error('候选版本标识不一致')
function run(script, args) {
  const result = spawnSync(process.execPath, [join(root, 'scripts', script), ...args], {
    cwd: root,
    env: { ...process.env, OAK_LOCAL_RELEASE: release },
    stdio: 'inherit',
  })
  if (result.error) throw result.error
  if (result.status !== 0) process.exit(result.status ?? 1)
}
if (mode === 'preview') {
  process.env.OAK_LOCAL_RELEASE = release
  process.env.OAK_LOCAL_ONLY = '1'
  process.env.OAK_PORT ??= '3219'
  process.env.PASCAL_DATA_DIR = join(root, '../.runtime/preview')
  process.env.PASCAL_DB_PATH = join(process.env.PASCAL_DATA_DIR, 'pascal.db')
  process.env.PASCAL_AI_DATA_DIR = join(process.env.PASCAL_DATA_DIR, 'profiles')
  console.log('独立测试版使用 .runtime/preview 目录，存档独立于日常编辑器。')
  await import('./start-local.mjs')
} else if (mode === 'promote' || mode === 'rollback') {
  if (mode === 'promote') {
    if (paths.length !== 1) throw Error('请指定完整的验收输出目录')
    const dir = resolve(paths[0])
    const summary = read(join(dir, 'summary.json'))
    if (
      summary.mode !== 'release' ||
      summary.release !== release ||
      summary.buildId !== id ||
      summary.platform !== process.platform ||
      summary.saved !== 2 ||
      summary.issues.length ||
      summary.runs.length !== 4 ||
      summary.runs[0]?.menu?.length !== 5
    )
      throw Error('候选版本未通过完整验收，原版本保持不变')
    const reports = summary.runs.map(({ label, runId }, index) => {
      if (label !== (index === 0 ? 'menu' : 'round-' + index)) throw Error('验收轮次不完整')
      const report = read(join(dir, label, 'load.json'))
      if (report.runId !== runId || report.graphHash !== summary.graphHash)
        throw Error('取样与验收记录不匹配')
      return report
    })
    if (new Set(reports.map((r) => r.runId)).size !== reports.length)
      throw Error('需要至少三次独立验收')
    for (const r of reports) {
      if (
        !r.runId ||
        r.build !== release ||
        r.buildId !== id ||
        r.graphHash !== reports[0].graphHash ||
        r.platform !== process.platform
      )
        throw Error('版本、平台或测试场景不一致')
      if (r === reports[0]) {
        if (
          r.errors?.length !== 0 ||
          r.menu?.length !== 5 ||
          r.menu.some((item) => !Number.isFinite(item.metrics.max) || item.metrics.max > 50) ||
          JSON.stringify(r.menu) !== JSON.stringify(summary.runs[0].menu)
        )
          throw Error('菜单实测未通过')
        continue
      }
      const issues = budget.checkPerformance(r, 'release')
      if (issues.length) throw Error(issues.join(' / '))
    }
    run('check-runtime-models.mjs', [])
  }
  if (previous.current !== release) {
    writeFileSync(active + '.tmp', JSON.stringify({ current: release, previous: previous.current }))
    renameSync(active + '.tmp', active)
  }
  console.log('下次启动使用', release)
} else {
  throw Error('使用 preview、promote <验收输出目录> 或 rollback')
}

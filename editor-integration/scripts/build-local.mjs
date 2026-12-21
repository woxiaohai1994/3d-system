import { spawnSync } from 'node:child_process'
import { copyFileSync, readFileSync, writeFileSync, renameSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { prepareModels } from './prepare-runtime-models.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const app = join(root, 'apps/editor')
const build = join(app, 'build')
const release = 'oak-' + Date.now().toString(36)
const env = {
  ...process.env,
  GOMAXPROCS: process.env.GOMAXPROCS || '4',
  OAK_LOCAL_RELEASE: release,
  NEXT_TELEMETRY_DISABLED: '1',
  NEXT_PUBLIC_ASSETS_CDN_URL: process.env.NEXT_PUBLIC_ASSETS_CDN_URL ?? '',
}
function run(command, args, cwd = root) {
  const result = spawnSync(command, args, { cwd, stdio: 'inherit', env })
  if (result.error) throw result.error
  if (result.status !== 0) throw Error(command + ' ' + args.join(' ') + ' failed')
}
function node(script, ...args) {
  run(process.execPath, [join(root, 'node_modules', script), ...args])
}
console.log('构建候选版本', release)
run('bun', ['run', 'postinstall'])
node('@typescript/native-preview/bin/tsgo.js', '-b', 'packages/mcp', 'packages/nodes')
for (const dir of ['packages/core/dist', 'packages/mcp/dist'])
  run('bun', ['scripts/fix-node-esm-imports.ts', dir])
node('@typescript/native-preview/bin/tsgo.js', '--noEmit', '-p', 'apps/editor')
const models = await prepareModels(join(app, 'public/backlot'))
env.NEXT_PUBLIC_OAK_MODEL_VARIANTS = JSON.stringify(models)
console.log('运行资源', Object.keys(models).length)
copyFileSync(join(app, 'tsconfig.json'), join(app, 'tsconfig.release.json'))
run(process.execPath, [join(root, 'node_modules/next/dist/bin/next'), 'build'], app)
const id = readFileSync(join(build, release, 'BUILD_ID'), 'utf8').trim()
if (!id) throw Error('构建不完整')
const pending = join(build, 'candidate.json')
writeFileSync(pending + '.tmp', JSON.stringify({ release, id, models }))
run(process.execPath, ['scripts/check-runtime-models.mjs', pending + '.tmp'])
renameSync(pending + '.tmp', pending)
console.log('候选版本已生成', release)

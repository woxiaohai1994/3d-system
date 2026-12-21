import { spawn, spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { startLanSharing } from './lan-share.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const workspace = dirname(root)
const windows = process.platform === 'win32'
const releaseFile = join(root, 'apps/editor/build/active.json')
const release = process.env.OAK_LOCAL_RELEASE || (process.env.OAK_DEV !== '1' && existsSync(releaseFile)
  ? JSON.parse(readFileSync(releaseFile, 'utf8')).current : null)
const port = Number(process.env.OAK_PORT || 3002)
const url = `http://localhost:${port}`

function run(command, args, env) {
  const result = spawnSync(command, args, { cwd: root, env, stdio: 'inherit' })
  if (result.error) throw result.error
  if (result.status !== 0) throw new Error(`${command} 执行失败，请查看上面的错误。`)
}

function openBrowser() {
  if (process.env.PASCAL_NO_OPEN === '1') return
  const command = windows ? 'cmd.exe' : process.platform === 'darwin' ? 'open' : 'xdg-open'
  const gallery = `${url}/scenes`
  const args = windows ? ['/d', '/c', 'start', '', gallery] : [gallery]
  const child = spawn(command, args, { stdio: 'ignore', detached: true })
  child.on('error', () => console.log(`请手动打开 ${url}`))
  child.unref()
}

async function main() {
  const [major, minor] = process.versions.node.split('.').map(Number)
  if (major < 20 || (major === 20 && minor < 9)) throw new Error('需要 Node.js 20.9+，建议安装 Node.js 22 LTS。')
  if (!existsSync(join(workspace, 'string-lights-plugin/package.json'))) {
    throw new Error('缺少 string-lights-plugin，请保留它与 editor-integration 在同一目录。')
  }
  await new Promise((done, reject) => {
    const server = createServer()
    server.once('error', () => reject(new Error(`端口 ${port} 已被占用。若编辑器已启动，请直接打开 ${url}；否则先关闭占用端口的程序。`)))
    server.listen(port, '127.0.0.1', () => server.close(done))
  })
  if (release) {
    if (!/^oak-[a-z0-9-]+$/.test(release) || !existsSync(join(root, 'apps/editor/build', release, 'BUILD_ID'))) {
      throw Error('本地运行包不完整，请重新构建或回滚。')
    }
    console.log(`启动已构建版本 ${release}`)
    const child = spawn(process.execPath, [join(root, 'node_modules/next/dist/bin/next'), 'start', '--hostname', '127.0.0.1', '--port', String(port)], {
      cwd: join(root, 'apps/editor'),
      env: { ...process.env, PORT: String(port), OAK_LOCAL_RELEASE: release, NODE_ENV: 'production' },
      stdio: 'inherit',
    })
    return watch(child)
  }
  const candidates = [
    join(homedir(), '.bun/bin', windows ? 'bun.exe' : 'bun'),
    ...(process.platform === 'darwin' && process.arch === 'arm64'
      ? [join(workspace, '.tools/bun-1.3.14/node_modules/@oven/bun-darwin-aarch64/bin/bun')]
      : []),
    'bun',
  ]
  const bun = candidates.find((candidate) => spawnSync(candidate, ['--version'], { encoding: 'utf8' }).status === 0)
  if (!bun) throw new Error('未找到 Bun。请安装 Bun 1.3.14 或更新版本：https://bun.sh/ ，然后重新启动。')
  const env = { ...process.env, PORT: String(port), PATH: `${dirname(process.execPath)}${windows ? ';' : ':'}${dirname(bun)}${windows ? ';' : ':'}${process.env.PATH ?? ''}` }
  console.log(`启动当前编辑器：${root}\n地址：${url}\n使用系统原有数据目录（或已有 PASCAL_DATA_DIR / PASCAL_DB_PATH 设置）。`)
  if (['next', 'nipplejs', '@mdi/js', '@use-gesture/react', 'qrcode.react', 'ws', 'bonjour-service'].some(name => !existsSync(join(root, 'node_modules', name, 'package.json')))) {
    if (spawnSync('git', ['--version']).status !== 0) throw new Error('首次安装还需要 Git：https://git-scm.com/')
    console.log('首次启动，正在安装依赖…')
    run(bun, ['install', '--frozen-lockfile'], env)
  }
  const harness = join(root,'harness')
  const harnessNode = join(harness,'node_modules/node/bin',windows?'node.exe':'node')
  const cli = join(harness,'node_modules/@deepseek-ai/dsh/package.json')
  const pins = JSON.parse(readFileSync(join(harness, 'package.json'), 'utf8')).dependencies
  if (!existsSync(harnessNode) || !existsSync(cli) || JSON.parse(readFileSync(cli, 'utf8')).version !== pins['@deepseek-ai/dsh'] || spawnSync(harnessNode,['--version'],{encoding:'utf8'}).stdout?.trim() !== 'v' + pins.node) {
    console.log('正在安装已锁定的 DeepSeek Harness 和专用 Node 运行时…')
    const install=spawnSync(windows?'npm.cmd':'npm',['ci','--workspaces=false','--no-audit','--no-fund'],{cwd:harness,env,stdio:'inherit',shell:windows})
    if(install.status!==0)throw Error('Harness 依赖安装失败')
  }
  run(bun, ['run', 'postinstall'], env)
  run(bun, ['run', '--cwd', 'packages/core', 'build'], env)
  run(bun, ['run', '--cwd', 'packages/nodes', 'build'], env)
  const child = spawn(bun, ['run', '--cwd', 'apps/editor', 'dev', '--hostname', '127.0.0.1', '--port', String(port)], { cwd: root, env, stdio: 'inherit' })
  return watch(child)
}

async function watch(child) {
  console.log('等待服务就绪；按 Ctrl+C 停止。')
  let stopped = false
  let closeSharing = () => {}
  child.on('error', (error) => { stopped = true; console.error(error.message); process.exitCode = 1 })
  child.on('exit', (code) => { stopped = true; closeSharing(); process.exitCode = code ?? 0 })
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => { stopped = true; child.kill(signal) })
  while (!stopped) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(3000) })
      await response.body?.cancel()
      if (response.ok) {
        if (process.env.OAK_LOCAL_ONLY === '1') {
          console.log(`本机编辑器已就绪 ${url}/scenes`)
          openBrowser()
          return
        }
        const closeLan = await startLanSharing(port)
        let closeLibrary = () => {}
        try {
          const { startLibrary } = await import('./roam-library.mjs')
          closeLibrary = await startLibrary(port)
        } catch (error) { console.warn('手机项目库未启动：', error.message) }
        closeSharing = () => { closeLibrary(); closeLan() }
        if (stopped) { closeSharing(); return }
        console.log(`编辑器已就绪：${url}/scenes`)
        openBrowser()
        return
      }
    } catch {}
    await new Promise((done) => setTimeout(done, 200))
  }
}

main().catch((error) => { console.error(error.message); process.exitCode = 1 })

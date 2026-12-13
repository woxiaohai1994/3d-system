import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { homedir } from 'node:os'
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { ExportJob, download } from './export-server'

const studio = import.meta.dir
const packagedPage = '灯效工作台.html'
const portable = existsSync(join(studio, packagedPage))
const portableEncoder = join(studio, 'runtime', 'ffmpeg.exe')
const binary =
  process.env.FFMPEG_PATH ||
  (portable && existsSync(portableEncoder) ? portableEncoder : Bun.which('ffmpeg')) ||
  (!portable && createRequire(import.meta.url)('ffmpeg-static'))
if (!binary || !existsSync(binary))
  throw Error('需要 FFmpeg，请运行 bun install 或设置 FFMPEG_PATH。')
const frontend = portable ? null : await (await import('./build-page')).buildPage()
const page = portable ? packagedPage : 'index.html'
const env = process.env
const defaultData =
  process.platform === 'win32' && env.APPDATA
    ? join(env.APPDATA, 'Pascal', 'data')
    : process.platform !== 'win32' && env.XDG_DATA_HOME
      ? join(env.XDG_DATA_HOME, 'pascal', 'data')
      : join(homedir(), '.pascal', 'data')
const dataDir = env.PASCAL_DB_PATH
  ? dirname(resolve(env.PASCAL_DB_PATH))
  : env.PASCAL_DATA_DIR || defaultData
let port = Number(env.LUMA_PORT || 4176)
async function frontendId() {
  return new Bun.CryptoHasher('sha256')
    .update(await Bun.file(join(studio, page)).arrayBuffer())
    .update(await Bun.file(join(studio, 'export-server.ts')).arrayBuffer())
    .digest('hex')
}
const openUI = () => {
  const url = 'http://127.0.0.1:' + port + '/'
  const child =
    process.platform === 'win32'
      ? spawn('explorer.exe', [url], { windowsHide: true, detached: true, stdio: 'ignore' })
      : spawn(process.platform === 'darwin' ? 'open' : 'xdg-open', [url], {
          detached: true,
          stdio: 'ignore',
        })
  child.on('error', () => console.log(url))
  child.unref()
}
if (process.argv.includes('--open')) {
  const buildId = await frontendId()
  // Launching an updated package must not reactivate an older renderer, or
  // interrupt an export that is already running in the older process.
  for (;;) {
    const existing = await fetch('http://127.0.0.1:' + port + '/api/health', {
      signal: AbortSignal.timeout(800),
    }).catch(() => null)
    if (!existing) break
    if (existing.ok && existing.headers.get('X-Luma-Build') === buildId) {
      openUI()
      process.exit(0)
    }
    if (port >= 65535) throw Error('没有可用的本地端口。')
    port++
  }
}
const server = Bun.serve<{ job?: ExportJob }>({
  port,
  hostname: '127.0.0.1',
  idleTimeout: 60,
  async fetch(req, server) {
    const url = new URL(req.url)
    if (!['127.0.0.1', 'localhost'].includes(url.hostname))
      return new Response(null, { status: 403 })
    if (url.pathname === '/encode') {
      if (req.headers.get('origin') !== url.origin) return new Response(null, { status: 403 })
      if (server.upgrade(req, { data: {} })) return
      return new Response(null, { status: 400 })
    }
    if (req.method !== 'GET') return new Response(null, { status: 405 })
    if (url.pathname === '/api/health')
      return new Response('luma-orb-studio', { headers: { 'X-Luma-Build': await frontendId() } })
    if (url.pathname === '/api/presets') {
      try {
        const raw = await readFile(join(dataDir, 'string-light-presets.json'), 'utf8')
        const library = JSON.parse(raw)
        if (!Array.isArray(library.colors) || !Array.isArray(library.effects)) throw Error()
        return Response.json(library, { headers: { 'Cache-Control': 'no-store' } })
      } catch (err) {
        if (err.code === 'ENOENT') return Response.json({ colors: [], effects: [] })
        return Response.json({ error: '共享预设读取失败，已载入内置预设。' }, { status: 500 })
      }
    }
    if (url.pathname.startsWith('/download/'))
      return download(url.pathname.slice(10), url.searchParams.get('name'))
    if (url.pathname === '/app.js' && frontend)
      return new Response(frontend.script, { headers: { 'Content-Type': 'text/javascript' } })
    const file = {
      '/': page,
      '/studio.css': 'studio.css',
      '/mark.svg': 'mark.svg',
    }[url.pathname]
    return file
      ? new Response(Bun.file(join(studio, file)), { headers: { 'Cache-Control': 'no-cache' } })
      : new Response(null, { status: 404 })
  },
  websocket: {
    maxPayloadLength: 16 * 1024 * 1024,
    idleTimeout: 0,
    open(ws) {
      ws.data.job = new ExportJob(binary!, (m) => ws.send(JSON.stringify(m)))
    },
    async message(ws, input) {
      const job = ws.data.job!
      try {
        if (job.busy) throw Error('导出帧未按顺序发送。')
        job.busy = true
        if (typeof input === 'string') await job.start(JSON.parse(input))
        else await job.frame(input)
      } catch (e) {
        if (!job.closed) {
          ws.send(JSON.stringify({ type: 'error', message: e.message }))
          ws.close()
        }
      } finally {
        job.busy = false
      }
    },
    close(ws) {
      void ws.data.job?.clean()
    },
  },
})
console.log('光序灯效工作台  ' + server.url)
if (process.argv.includes('--open')) openUI()

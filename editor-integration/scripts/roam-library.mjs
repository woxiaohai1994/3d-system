import { spawn } from 'node:child_process'
import { createHash, randomBytes, randomInt } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { homedir, hostname, networkInterfaces } from 'node:os'
import { join } from 'node:path'
import { Bonjour } from 'bonjour-service'
import { WebSocketServer } from 'ws'

const token = () => randomBytes(24).toString('base64url')
const digest = (value) => createHash('sha256').update(value).digest('hex')
const lan = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/
const send = (socket, data) => {
  if (socket?.readyState === 1) socket.send(JSON.stringify(data))
}
function launch(url) {
  const windows = process.platform === 'win32'
  const child = spawn(
    windows ? 'rundll32.exe' : process.platform === 'darwin' ? 'open' : 'xdg-open',
    windows ? ['url.dll,FileProtocolHandler', url] : [url],
    { detached: true, stdio: 'ignore' },
  )
  child.on('error', () => console.warn('请在本机浏览器打开导演台漫游窗口'))
  child.unref()
}

export async function startLibrary(port, options = {}) {
  const addresses = Object.values(networkInterfaces())
    .flat()
    .filter((n) => n?.family === 'IPv4' && !n.internal && lan.test(n.address))
    .map((n) => n.address)
  const ip = process.env.PASCAL_PHONE_IP || addresses[0]
  if (!addresses.includes(ip) || process.env.PASCAL_ROAM_DISCOVERY === '0') return () => {}
  const directory = options.directory || join(homedir(), '.oak-roam')
  const file = join(directory, 'devices.json')
  let devices = []
  try {
    devices = JSON.parse(readFileSync(file, 'utf8')).filter((d) => d.until > Date.now())
  } catch {}
  function save(next) {
    mkdirSync(directory, { recursive: true, mode: 0o700 })
    writeFileSync(file, JSON.stringify(next), { mode: 0o600 })
    devices = next
  }
  const hubPort = options.hubPort ?? port + 1
  const editor = 'http://127.0.0.1:' + port
  const mobile = 'http://' + ip + ':' + hubPort
  const name = '栎庭 · ' + hostname().split('.')[0].slice(0, 15)
  const html = readFileSync(new URL('./roam-library.html', import.meta.url))
  const ws = new WebSocketServer({ noServer: true, maxPayload: 4096 })
  const desks = new Set()
  const pending = new Map()
  const rendererKey = token()
  let renderer,
    job,
    current,
    timer,
    warmed = false
  const broadcast = () => {
    for (const desk of desks) send(desk, { requests: [...pending.keys()] })
  }
  function cancel(code) {
    const request = pending.get(code)
    if (!request) return
    clearTimeout(request.timer)
    pending.delete(code)
    broadcast()
    return request.socket
  }
  function finish(error) {
    clearTimeout(timer)
    if (error) send(job?.socket, { error })
    job = undefined
  }
  function render() {
    if (renderer && job) send(renderer, { id: job.id, key: job.key, view: job.view })
  }
  function onDesktop(socket, path) {
    if (path === '/desk') {
      desks.add(socket)
      broadcast()
      socket.on('close', () => desks.delete(socket))
      socket.on('message', (data) => {
        const [action, code] = data.toString().split(':')
        if (!['accept', 'deny'].includes(action)) return
        const target = cancel(code)
        if (!target) return
        if (action === 'deny') return send(target, { error: '电脑已拒绝连接' })
        const secret = token()
        try {
          save([...devices.slice(-31), { hash: digest(secret), until: Date.now() + 90 * 86400000 }])
          send(target, { secret })
        } catch {
          send(target, { error: '电脑未能保存配对，请重试' })
        }
      })
      return
    }
    if (path !== '/render/' + rendererKey || renderer) return socket.close()
    renderer = socket
    render()
    socket.on('close', () => {
      renderer = current = undefined
      finish('电脑漫游窗口已关闭，请重新选项目')
    })
    socket.on('message', (data) => {
      let msg
      try {
        msg = JSON.parse(data.toString())
      } catch {
        return
      }
      if (msg?.released === current?.key && current) current = undefined
      if (!job || msg?.key !== job.key) return
      if (msg.error) return finish('电脑未能加载项目，请检查电脑后重试')
      const url = msg.url
      if (
        typeof url !== 'string' ||
        !/^https?:\/\/[\d.]+:\d+\/join\/[\w-]{32}$/.test(url) ||
        new URL(url).hostname !== ip
      )
        return
      current = { key: job.key, hash: job.hash }
      send(job.socket, { url })
      finish()
    })
  }
  function onPhone(socket) {
    let hash,
      code,
      listing = false
    const ids = new Set()
    socket.on('close', () => {
      if (pending.get(code)?.socket === socket) cancel(code)
      if (job?.socket === socket) {
        send(renderer, { stop: true })
        finish()
      }
    })
    socket.on('message', async (data) => {
      let msg
      try {
        msg = JSON.parse(data.toString())
      } catch {
        return
      }
      if (!msg || typeof msg !== 'object') return
      if (msg.ask) {
        if (pending.has(code)) return
        if (!desks.size) return send(socket, { error: '请先在电脑本机打开导演台项目列表' })
        if (pending.size >= 3) return send(socket, { error: '电脑正在处理其他连接，请稍后重试' })
        do {
          code = String(randomInt(100000, 1000000))
        } while (pending.has(code))
        pending.set(code, {
          socket,
          timer: setTimeout(() => send(cancel(code), { error: '确认已超时，请重新连接' }), 60000),
        })
        broadcast()
        return send(socket, { code })
      }
      if (typeof msg.secret === 'string') hash = digest(msg.secret)
      if (!devices.some((d) => d.hash === hash && d.until > Date.now()))
        return send(socket, { pair: true, name })
      try {
        if (msg.forget) {
          save(devices.filter((d) => d.hash !== hash))
          if (current?.hash === hash) {
            current = undefined
            send(renderer, { stop: true })
          }
          if (job?.hash === hash) finish()
          return send(socket, { pair: true, name })
        }
        if (msg.list && !listing) {
          listing = true
          try {
            const response = await fetch(editor + '/api/scenes?limit=500', {
              signal: AbortSignal.timeout(15000),
            })
            if (!response.ok) throw Error()
            const { scenes } = await response.json()
            ids.clear()
            const projects = scenes
              .filter((s) => /^[\w-]{1,64}$/.test(s.id))
              .map(({ id, name, nodeCount, updatedAt }) => {
                ids.add(id)
                return { id, name, nodeCount, updatedAt }
              })
            send(socket, { name, projects })
            if (!warmed && !options.quiet) {
              // Next compiles the desktop renderer lazily. Let browsing overlap that work.
              warmed = true
              fetch(editor + '/roam-host')
                .then((response) => response.body?.cancel())
                .catch(() => {})
            }
          } finally {
            listing = false
          }
        } else if (ids.has(msg.preview)) {
          const res = await fetch(editor + '/api/scenes/' + msg.preview + '/thumbnail', {
            signal: AbortSignal.timeout(12000),
          })
          if (!res.ok) return
          const mime = res.headers.get('content-type')
          if (!/^image\/(png|jpeg|webp)$/.test(mime)) return
          send(socket, {
            preview: msg.preview,
            image:
              'data:' + mime + ';base64,' + Buffer.from(await res.arrayBuffer()).toString('base64'),
          })
        } else if (msg.open) {
          if (!ids.has(msg.open)) return send(socket, { error: '请刷新项目列表' })
          if (job || (current && current.hash !== hash))
            return send(socket, { error: '电脑正在为其他会话加载或漫游' })
          job = {
            socket,
            id: msg.open,
            key: token(),
            hash,
            view: ['walk', 'drone'].includes(msg.view) ? msg.view : 'third',
          }
          timer = setTimeout(() => {
            send(renderer, { stop: true })
            finish('打开超时，请检查电脑浏览器是否开启')
          }, 90000)
          current = undefined
          if (renderer) render()
          else (options.launch || launch)(editor + '/roam-host#' + rendererKey)
        }
      } catch {
        send(socket, { error: '读取项目失败，请刷新重试' })
      }
    })
  }

  const servers = []
  let bonjour
  function close() {
    finish()
    for (const { timer } of pending.values()) clearTimeout(timer)
    for (const s of ws.clients) s.terminate()
    for (const server of servers) {
      server.close()
      server.closeAllConnections()
    }
    bonjour?.unpublishAll(() => bonjour.destroy())
  }
  try {
    for (const host of ['127.0.0.1', ip]) {
      const local = host === '127.0.0.1'
      const server = createServer((req, res) => {
        if (
          local ||
          req.method !== 'GET' ||
          req.url !== '/projects' ||
          req.headers.host !== ip + ':' + hubPort ||
          !lan.test(req.socket.remoteAddress)
        )
          return res.writeHead(404).end()
        res
          .writeHead(200, {
            'Content-Type': 'text/html; charset=utf-8',
            'Cache-Control': 'no-store',
            'X-Frame-Options': 'DENY',
            'Referrer-Policy': 'no-referrer',
          })
          .end(html)
      })
      server.on('upgrade', (req, connection, head) => {
        const from = req.headers.origin
        if (
          req.headers.host !== host + ':' + hubPort ||
          (local
            ? ![editor, 'http://localhost:' + port].includes(from)
            : from !== mobile || req.url !== '/library' || !lan.test(req.socket.remoteAddress))
        )
          return connection.destroy()
        ws.handleUpgrade(req, connection, head, (socket) => {
          socket.on('error', () => socket.terminate())
          if (local) onDesktop(socket, req.url)
          else onPhone(socket)
        })
      })
      await new Promise((ok, fail) => server.once('error', fail).listen(hubPort, host, ok))
      servers.push(server)
    }
    if (!options.quiet) {
      bonjour = new Bonjour({ interface: ip }, (error) =>
        console.warn('局域网发现不可用', error.message),
      )
      const service = bonjour.publish({
        name,
        type: 'oakroam',
        port: hubPort,
        disableIPv6: true,
        txt: { ip },
        host: 'oak-' + digest(ip).slice(0, 10) + '.local',
      })
      service.on('error', (error) => console.warn('无法发布手机漫游服务', error.message))
      console.log('手机项目库已启动', mobile + '/projects')
    }
    return close
  } catch (error) {
    close()
    throw error
  }
}

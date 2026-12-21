import { randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createServer, type IncomingMessage, request, type ServerResponse } from 'node:http'
import { createServer as secureServer } from 'node:https'
import { WebSocket, WebSocketServer } from 'ws'
import { installRoam, installTargets } from './roam-install'

// One temporary listener per desktop tab. Never expose the editor or a generic HTTP proxy.
const publicFile =
  /^\/(?:_next\/static|__nextjs_font|audios|decoders|fonts|hdri|icons|items|material|walkers)\/[\w./@+~%()[\] -]+$/
const token = () => randomBytes(24).toString('base64url')

export async function openPhoneSession(origin: string, ip: string, port: number) {
  const cert = process.env.PASCAL_PHONE_CERT
  const key = process.env.PASCAL_PHONE_KEY
  const tls = cert || key ? { cert: readFileSync(cert!), key: readFileSync(key!) } : null
  const pair = '/join/' + token()
  const owner = '/host/' + token()
  const cookie = 'pad_' + token().slice(0, 8) + '=' + token()
  const assets = new Set<string>()
  let address = ''
  let desktop: WebSocket | undefined
  let mobile: WebSocket | undefined
  let reconnect: ReturnType<typeof setTimeout> | undefined
  let claimed = false
  let handoff = ''
  let handoffUntil = 0
  let client = ''
  let alive = true
  const urlFor = (path: string) => (tls ? 'https://' : 'http://') + address + path
  const authorized = (req: IncomingMessage) => req.headers.cookie?.split('; ').includes(cookie)
  function serve(req: IncomingMessage, res: ServerResponse) {
    const end = (status: number) => res.writeHead(status).end()
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('X-Frame-Options', 'DENY')
    if (req.headers.host !== address || req.method !== 'GET' || !desktop) return end(403)
    if (
      (!claimed && req.url === pair) ||
      (handoff && req.url === handoff && Date.now() < handoffUntil)
    ) {
      handoff = ''
      claimed = true
      res.setHeader(
        'Set-Cookie',
        cookie + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=14400' + (tls ? '; Secure' : ''),
      )
      res.setHeader('Location', '/phone')
      return end(303)
    }
    if (!authorized(req)) return end(403)
    const raw = req.url?.split('?')[0] ?? ''
    // Keep the single-use join URL out of home-screen bookmarks.
    if (raw === '/phone.webmanifest') {
      res.writeHead(200, { 'Content-Type': 'application/manifest+json' })
      res.end(
        JSON.stringify({
          name: '场景漫游',
          short_name: '场景漫游',
          start_url: '/phone',
          scope: '/phone',
          display: 'standalone',
          background_color: '#09090b',
          theme_color: '#09090b',
          icons: [{ src: '/icons/camera.png', type: 'image/png' }],
        }),
      )
      return
    }
    let path: string
    try {
      path = decodeURIComponent(raw)
    } catch {
      return end(400)
    }
    if (
      path.includes('..') ||
      path.includes('%') ||
      !(
        path === '/phone' ||
        path === '/favicon.ico' ||
        path === '/oak-roam.apk' ||
        publicFile.test(path) ||
        assets.has(path)
      )
    )
      return end(404)
    const upstream = request(
      {
        hostname: '127.0.0.1',
        port,
        path: raw,
        method: 'GET',
        headers: req.headers.range
          ? { range: req.headers.range }
          : { 'accept-encoding': req.headers['accept-encoding'] ?? 'identity' },
      },
      (response) => {
        for (const name of [
          'content-type',
          'content-encoding',
          'vary',
          'content-length',
          'content-range',
          'accept-ranges',
        ]) {
          const value = response.headers[name]
          if (value) res.setHeader(name, value)
        }
        if (path === '/oak-roam.apk' && response.statusCode === 200) {
          res.setHeader('Content-Type', 'application/vnd.android.package-archive')
          res.setHeader('Content-Disposition', 'attachment; filename="oak-roam.apk"')
        }
        res.writeHead(response.statusCode ?? 502)
        response.on('error', () => res.destroy()).pipe(res)
      },
    )
    upstream.on('error', () => {
      if (!res.headersSent) end(502)
      else res.destroy()
    })
    res.on('close', () => upstream.destroy())
    upstream.end()
  }
  const server = tls ? secureServer(tls, serve) : createServer(serve)
  const bridge = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 * 1024 })
  const pad = new WebSocketServer({ noServer: true, maxPayload: 1024 * 1024 })
  let lastPong = Date.now()
  function close() {
    clearTimeout(reconnect)
    clearInterval(ping)
    clearTimeout(expiry)
    for (const ws of [...bridge.clients, ...pad.clients]) ws.terminate()
    server.close()
    server.closeAllConnections()
  }
  const ping = setInterval(() => {
    if (Date.now() - lastPong > 30000) close()
    else desktop?.ping()
    if (mobile) {
      if (!alive) mobile.terminate()
      else {
        alive = false
        mobile.ping()
      }
    }
  }, 10000)
  const expiry = setTimeout(close, 180000)
  server.on('upgrade', (req, socket, head) => {
    if (req.headers.host !== address) return socket.destroy()
    const isOwner = !desktop && req.headers.origin === origin && req.url === owner
    if (
      !isOwner &&
      (!desktop ||
        req.headers.origin !== (tls ? 'https://' : 'http://') + address ||
        !authorized(req))
    )
      return socket.destroy()
    const hmr = req.url?.split('?')[0] === '/_next/hmr'
    // A standalone home-screen launch carries the same temporary auth cookie.
    // It can take over from Safari, but there is only one controller at a time.
    const route = req.url?.match(/^\/pad(\/app)?\?session=([a-z0-9]{24})$/)
    if (!isOwner && !hmr && (!route || (mobile && !route[1] && route[2] !== client)))
      return socket.destroy()
    ;(isOwner ? bridge : pad).handleUpgrade(req, socket, head, (ws) => {
      ws.on('error', () => ws.terminate())
      if (isOwner) {
        desktop = ws
        ws.on('pong', () => {
          lastPong = Date.now()
        })
        ws.once('close', close)
        // Installation is a host-only operation. A handset can request the dialog,
        // but cannot enumerate devices or choose a signing target.
        let choices: string[] = []
        ws.on('message', async (data) => {
          const text = data.toString()
          if (text === 'ios:list') {
            try {
              const phones = await installTargets()
              choices = phones.filter((p) => p.enabled).map((p) => p.id)
              ws.send('ios:' + JSON.stringify({ phones }))
            } catch {
              ws.send('ios:' + JSON.stringify({ phones: [] }))
            }
            return
          }
          if (text.startsWith('ios:install:')) {
            const id = text.slice('ios:install:'.length)
            if (!choices.includes(id)) return
            choices = []
            const result = await installRoam(id)
            ws.send('ios:' + JSON.stringify({ installed: result }))
            mobile?.send(JSON.stringify({ installNote: result }))
            return
          }
          if (!mobile) return
          if (text.startsWith('{"graph":')) {
            assets.clear()
            for (const m of text.matchAll(
              /asset:\/\/([\w-]+)|\/backlot\/[\w/-]+\.(?:webp|glb|png|jpg)|\/api\/model-assets\/[\w-]+\/(?:file|thumbnail)/g,
            )) {
              assets.add(m[1] ? '/api/scene-assets/' + m[1] : m[0])
            }
          }
          mobile.send(text)
        })
      } else if (hmr) {
        // Next dev delivers part of the page hydration data through this socket.
        // Do not relay browser commands or logs back into the development server.
        const target = '127.0.0.1:' + port
        const dev = new WebSocket('ws://' + target + req.url, { origin: 'http://' + target })
        dev.on('error', () => ws.terminate())
        dev.on('message', (data, binary) => {
          if (binary) ws.send(data, { binary })
        })
        dev.on('close', () => ws.close())
        ws.on('close', () => dev.terminate())
      } else {
        const previous = mobile
        mobile = ws
        client = route![2]!
        alive = true
        ws.on('pong', () => {
          if (ws === mobile) alive = true
        })
        if (previous) {
          previous.close(4001, 'Controller replaced')
          desktop?.send('waiting')
        }
        clearTimeout(reconnect)
        clearTimeout(expiry)
        desktop?.send('connected')
        ws.once('close', () => {
          if (ws !== mobile) return
          mobile = undefined
          if (desktop?.readyState !== WebSocket.OPEN) return
          desktop.send('waiting')
          reconnect = setTimeout(() => {
            desktop?.send('disconnected')
            desktop?.close()
          }, 60000)
        })
        ws.on('message', (data, binary) => {
          if (ws !== mobile) return
          if (binary) {
            if (Buffer.isBuffer(data) && data[0] === 255 && data[1] === 216)
              desktop?.send(data, { binary: true })
            return
          }
          const text = data.toString()
          if (text.startsWith('ios:')) return
          if (text === 'ticket') {
            handoff = '/join/' + token()
            handoffUntil = Date.now() + 180000
            ws.send(
              JSON.stringify({ handoff: urlFor(handoff), mac: process.platform === 'darwin' }),
            )
            return
          }
          if (text === 'ping') {
            ws.send('pong')
            return
          }
          if (text.length <= (text.startsWith('rtc:') ? 32768 : 1024)) desktop?.send(text)
        })
      }
    })
  })
  try {
    await new Promise<void>((resolve, reject) =>
      server.once('error', reject).listen(0, ip, resolve),
    )
    const bound = server.address()
    if (!bound || typeof bound === 'string') throw Error('No listener')
    address = ip + ':' + bound.port
    return {
      url: urlFor(pair),
      socket: (tls ? 'wss://' : 'ws://') + address + owner,
    }
  } catch (err) {
    close()
    throw err
  }
}

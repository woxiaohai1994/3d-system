import { createServer, request } from 'node:http'
import { createRequire } from 'node:module'
import { networkInterfaces } from 'node:os'

function privateIPv4(address) {
  return /^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(address ?? '')
}

const apiPath = /^\/api\/(?:health|light-presets|scenes(?:\/[a-z0-9-]+(?:\/(?:events|thumbnail))?)?|scene-assets\/[a-z0-9-]+|model-assets(?:\/[\w-]+){0,2}|ai\/(?:preferences|reference|assets\/analyze|chat|summarize))$/
const pagePath = /^\/(?:scenes|scene\/[a-z0-9-]+(?:\/thumbnail-preview)?|import|terms|privacy|favicon\.ico)$/
const publicPath = /^\/(?:_next\/static|__nextjs_font|audios|camera-rig-python|decoders|demos|fonts|hdri|icons|items|material)\//
const forwardedHeaders = [
  'accept', 'accept-encoding', 'accept-language', 'content-type', 'content-length',
  'if-match', 'if-none-match', 'last-event-id', 'range', 'rsc', 'next-router-state-tree',
  'next-router-prefetch', 'next-router-segment-prefetch', 'next-url', 'x-model-filename',
  'x-nextjs-html-request-id', 'x-nextjs-request-id', 'next-hmr-refresh',
  'authorization', 'x-pascal-scene-token',
]

function matchesListener(incoming) {
  return privateIPv4(incoming.socket.remoteAddress) &&
    incoming.headers.host === `${incoming.socket.localAddress}:${incoming.socket.localPort}`
}

export function lanHandler(port) {
  return (incoming, outgoing) => {
    const finish = (status, headers = {}) => outgoing.writeHead(status, headers).end()
    const authority = `${incoming.socket.localAddress}:${incoming.socket.localPort}`
    const origin = incoming.headers.origin
    if (!matchesListener(incoming) ||
        (origin && origin !== `http://${authority}`)) return finish(403)

    const read = incoming.method === 'GET' || incoming.method === 'HEAD'
    if (!read && !origin) return finish(403)
    const raw = incoming.url ?? ''
    if (!raw.startsWith('/') || raw.startsWith('//')) return finish(400)
    let url, path
    try {
      url = new URL(raw, 'http://localhost')
      path = decodeURIComponent(url.pathname)
    } catch { return finish(400) }
    if (/[\\%\x00-\x1f]/.test(path) || path.split('/').some(part => part === '..' || part === '.')) return finish(400)
    if (read && path === '/') return finish(307, { Location: '/scenes' })
    if (read && path === '/_next/image') {
      const src = url.searchParams.get('url') ?? ''
      // Let the browser request the original through the same route checks.
      const image = URL.canParse(src, 'http://localhost') && new URL(src, 'http://localhost')
      if (!image || image.origin !== 'http://localhost' ||
          !(publicPath.test(image.pathname) || /^\/api\/(scenes|model-assets)\/[\w-]+\/thumbnail$/.test(image.pathname))) return finish(404)
      return finish(307, { Location: image.pathname + image.search })
    }
    if (!apiPath.test(path) && !(read && (pagePath.test(path) || publicPath.test(path) || /^\/[\w-]+\.svg$/.test(path))))
      return finish(404)

    const target = `127.0.0.1:${port}`
    const headers = { host: target, 'x-forwarded-for': incoming.socket.remoteAddress }
    for (const name of forwardedHeaders) {
      if (incoming.headers[name] !== undefined) headers[name] = incoming.headers[name]
    }
    if (origin) headers.origin = `http://${target}`
    const upstream = request({
      hostname: '127.0.0.1', port, path: url.pathname + url.search, method: incoming.method, headers,
    }, response => {
      const headers = { ...response.headers }
      delete headers['access-control-allow-origin']
      outgoing.writeHead(response.statusCode ?? 502, headers)
      outgoing.flushHeaders()
      response.on('error', () => outgoing.destroy())
      response.pipe(outgoing)
    })
    upstream.on('error', () => {
      if (!outgoing.headersSent && !outgoing.destroyed) finish(502)
      else outgoing.destroy()
    })
    outgoing.on('close', () => upstream.destroy())
    incoming.on('error', () => upstream.destroy())
    incoming.pipe(upstream)
  }
}

export async function startLanSharing(port) {
  // Next's dev client reloads the page repeatedly if its HMR socket cannot connect.
  const { ProxyServer } = createRequire(import.meta.url)('next/dist/compiled/httpxy')
  const target = `127.0.0.1:${port}`
  const hmr = new ProxyServer({ target: `http://${target}`, changeOrigin: true, ws: true })
  const sockets = new Set()
  const interfaces = Object.entries(networkInterfaces()).flatMap(([name, entries]) =>
    (entries ?? []).filter(entry => !entry.internal && entry.family === 'IPv4' && privateIPv4(entry.address))
      .map(entry => [entry.address, name]))
  const servers = []
  for (const [address, name] of new Map(interfaces)) {
    const server = createServer(lanHandler(port))
    server.on('upgrade', (req, socket, head) => {
      if (!matchesListener(req) || req.headers.origin !== `http://${req.headers.host}` ||
          req.url?.split('?')[0] !== '/_next/hmr') return socket.destroy()
      req.headers = {
        host: target, origin: `http://${target}`, connection: 'Upgrade', upgrade: 'websocket',
        'sec-websocket-key': req.headers['sec-websocket-key'],
        'sec-websocket-version': req.headers['sec-websocket-version'],
      }
      sockets.add(socket)
      socket.once('close', () => sockets.delete(socket))
      hmr.ws(req, socket, {}, head).catch(() => socket.destroy())
    })
    try {
      await new Promise((ok, fail) => server.once('error', fail).listen(port, address, ok))
      servers.push(server)
      console.log(`局域网共享（${name}）：http://${address}:${port}/scenes`)
    } catch (error) {
      console.error(`无法在 ${address}:${port} 开启共享：${error.message}`)
    }
  }
  if (!servers.length) console.warn('没有可用的局域网共享地址。请检查网络连接和端口。')
  return () => {
    for (const socket of sockets) socket.destroy()
    for (const server of servers) { server.close(); server.closeAllConnections() }
  }
}

import { networkInterfaces } from 'node:os'
import { openPhoneSession } from '@/lib/phone-session'
import { guardSceneApiRequest } from '@/lib/scene-api-security'

export async function POST(request: Request) {
  const origin = request.headers.get('origin')
  const host = request.headers.get('host')
  if (
    !host ||
    !/^(localhost|127\.0\.0\.1):\d+$/.test(host) ||
    origin !== 'http://' + host ||
    request.headers.get('x-phone-session') !== 'start'
  )
    return new Response(null, { status: 403 })
  const guard = guardSceneApiRequest(request)
  if (guard) return guard
  const ips = Object.values(networkInterfaces())
    .flatMap((entries) => entries ?? [])
    .filter(
      (n) =>
        !n.internal &&
        n.family === 'IPv4' &&
        /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(n.address),
    )
    .map((n) => n.address)
  const address = process.env.PASCAL_PHONE_IP || ips[0]
  if (!address || !ips.includes(address))
    return Response.json({ error: '请检查电脑的局域网连接和 IP 地址' }, { status: 503 })
  try {
    const session = await openPhoneSession(origin, address, Number(new URL(origin).port))
    return Response.json(session, { headers: { 'Cache-Control': 'no-store' } })
  } catch {
    return Response.json(
      { error: '无法启动手机连接，请检查网络或 HTTPS 证书配置' },
      { status: 503 },
    )
  }
}

import { guardAIRequest, readBody } from '@/lib/integration-ai/provider'
import { webHarness, webRequest } from '@/lib/integration-ai/web-harness'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export async function POST(request: Request) {
  const denied = guardAIRequest(request)
  if (denied) return denied
  try {
    if (!request.body || !request.headers.get('content-type')?.startsWith('application/json'))
      return new Response(null, { status: 415 })
    const input = webRequest.safeParse(JSON.parse(await readBody(request.body, request.signal)))
    if (!input.success) return Response.json({ error: '无效的场景连接请求' }, { status: 400 })
    return Response.json(await webHarness(input.data), { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    return Response.json(
      { error: error instanceof Error ? error.message : '场景连接失败' },
      { status: 409 },
    )
  }
}

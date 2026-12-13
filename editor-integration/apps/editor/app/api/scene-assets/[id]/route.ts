import { createHash, randomUUID } from 'node:crypto'
import { createReadStream, openAsBlob } from 'node:fs'
import { link, mkdir, open, rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { resolveDefaultDatabasePath } from '@pascal-app/mcp/storage'
import { guardAIRequest } from '@/lib/integration-ai/provider'
import { guardSceneApiRequest } from '@/lib/scene-api-security'

export const runtime = 'nodejs'
const maxBytes = 200 * 1024 * 1024
type Context = { params: Promise<{ id: string }> }

function filePath(id: string) {
  if (!/^(?:[0-9a-z]{16}|[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12})$/.test(id)) return null
  return join(dirname(resolveDefaultDatabasePath()), 'scene-assets', id)
}

export async function GET(request: Request, { params }: Context) {
  const denied = guardSceneApiRequest(request)
  if (denied) return denied
  const path = filePath((await params).id)
  if (!path) return new Response(null, { status: 404 })
  try {
    const blob = await openAsBlob(path)
    return new Response(blob, {
      headers: {
        'Content-Type': 'application/octet-stream',
        'Content-Disposition': 'attachment',
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'private, max-age=31536000, immutable',
      },
    })
  } catch (error) {
    // Node's openAsBlob also reports ERR_INVALID_ARG_VALUE for missing paths.
    if (['ENOENT', 'ERR_INVALID_ARG_VALUE'].includes((error as NodeJS.ErrnoException).code ?? ''))
      return new Response(null, { status: 404 })
    throw error
  }
}

export async function PUT(request: Request, { params }: Context) {
  const denied = guardAIRequest(request)
  if (denied) return denied
  const path = filePath((await params).id)
  if (!path || !request.body) return new Response(null, { status: 400 })
  if (Number(request.headers.get('content-length')) > maxBytes)
    return new Response(null, { status: 413 })
  await mkdir(dirname(path), { recursive: true })
  const temporary = join(dirname(path), randomUUID() + '.tmp')
  const handle = await open(temporary, 'wx', 0o600)
  try {
    let size = 0
    const hash = createHash('sha256')
    const reader = request.body.getReader()
    try {
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        size += value.byteLength
        if (size > maxBytes) return new Response(null, { status: 413 })
        hash.update(value)
        await handle.writeFile(value)
      }
    } finally {
      await reader.cancel().catch(() => {})
      reader.releaseLock()
    }
    // Linking publishes the complete file once even if two browsers migrate it together.
    try {
      await link(temporary, path)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
      const previous = createHash('sha256')
      for await (const chunk of createReadStream(path)) previous.update(chunk)
      if (previous.digest('hex') !== hash.digest('hex')) return new Response(null, { status: 409 })
    }
    return new Response(null, { status: 204 })
  } finally {
    await handle.close()
    await rm(temporary, { force: true })
  }
}

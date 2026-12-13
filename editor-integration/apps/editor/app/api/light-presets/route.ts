import { createHash, randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { resolveDefaultDatabasePath } from '@pascal-app/mcp/storage'
import { parsePresetLibrary } from '@xiaohai/pascal-string-lights/preset-store'
import { guardAIRequest, readBody } from '@/lib/integration-ai/provider'
import { guardSceneApiRequest } from '@/lib/scene-api-security'

export const runtime = 'nodejs'
const file = () => join(dirname(resolveDefaultDatabasePath()), 'string-light-presets.json')
const tag = (data: string) => '"' + createHash('sha256').update(data).digest('hex') + '"'
function current() {
  try {
    return readFileSync(file(), 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    return '{"colors":[],"effects":[]}'
  }
}
export function GET(request: Request) {
  const denied = guardSceneApiRequest(request)
  if (denied) return denied
  const data = current()
  return new Response(data, {
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ETag: tag(data) },
  })
}
export async function PUT(request: Request) {
  const denied = guardAIRequest(request)
  if (denied) return denied
  let data: string
  try {
    if (!request.body) return new Response(null, { status: 400 })
    data = JSON.stringify(
      parsePresetLibrary(JSON.parse(await readBody(request.body, request.signal, 1024 * 1024))),
    )
  } catch {
    return new Response(null, { status: 400 })
  }
  // Keep comparison and replacement in one synchronous turn in the shared editor process.
  if (request.headers.get('if-match') !== tag(current())) return new Response(null, { status: 409 })
  const path = file()
  mkdirSync(dirname(path), { recursive: true })
  const tmp = path + '.' + randomUUID()
  try {
    writeFileSync(tmp, data, { mode: 0o600 })
    renameSync(tmp, path)
  } finally {
    rmSync(tmp, { force: true })
  }
  return new Response(null, { status: 204, headers: { ETag: tag(data) } })
}

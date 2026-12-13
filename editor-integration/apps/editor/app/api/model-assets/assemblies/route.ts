import { randomUUID } from 'node:crypto'
import { mkdir, readdir, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { SceneGraph } from '@pascal-app/core/clone-scene-graph'
import { resolveDefaultDatabasePath } from '@pascal-app/mcp/storage'
import { assemblyPayload, validateAssembly } from '@/lib/assembly-schema'
import { guardAIRequest, readBody } from '@/lib/integration-ai/provider'
import { guardSceneApiRequest, sceneApiJson, sceneApiPreflight } from '@/lib/scene-api-security'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
const folder = () => join(dirname(resolveDefaultDatabasePath()), 'assemblies')
const valid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/
const path = (id: string) => join(folder(), id + '.json')
export function OPTIONS(req: Request) {
  return sceneApiPreflight(req)
}
export async function GET(req: Request) {
  const denied = guardSceneApiRequest(req)
  if (denied) return denied
  const id = new URL(req.url).searchParams.get('id')
  if (id !== null) {
    if (!valid.test(id)) return sceneApiJson(req, {}, { status: 400 })
    try {
      return sceneApiJson(req, JSON.parse(await readFile(path(id), 'utf8')))
    } catch {
      return sceneApiJson(req, {}, { status: 404 })
    }
  }
  await mkdir(folder(), { recursive: true })
  const list = []
  for (const name of await readdir(folder())) {
    if (!name.endsWith('.json') || !valid.test(name.slice(0, -5))) continue
    try {
      const { summary } = JSON.parse(await readFile(join(folder(), name), 'utf8'))
      if (summary?.id === name.slice(0, -5)) list.push(summary)
    } catch {
      /* A broken file must not hide the rest of the library. */
    }
  }
  return sceneApiJson(
    req,
    list.sort((a, b) => b.created - a.created),
  )
}
export async function POST(req: Request) {
  const denied = guardAIRequest(req)
  if (denied) return denied
  let data
  try {
    if (!req.body) throw Error()
    data = assemblyPayload.parse(JSON.parse(await readBody(req.body, req.signal, 24 * 1024 * 1024)))
    validateAssembly(data.graph as SceneGraph)
  } catch {
    return sceneApiJson(req, { error: '组合数据无效或超过 24 MB。' }, { status: 400 })
  }
  const id = randomUUID()
  const summary = {
    id,
    name: data.name,
    created: Date.now(),
    count: Object.keys(data.graph.nodes).length,
  }
  await mkdir(folder(), { recursive: true })
  const temp = path(id) + '.tmp'
  try {
    await writeFile(temp, JSON.stringify({ summary, graph: data.graph }), { flag: 'wx' })
    await rename(temp, path(id))
  } finally {
    await unlink(temp).catch(() => {})
  }
  return sceneApiJson(req, summary, { status: 201 })
}

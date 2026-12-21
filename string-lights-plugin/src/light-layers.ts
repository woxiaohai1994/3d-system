import { type AnyNode, type AnyNodeId, useScene } from '@pascal-app/core'
import { z } from 'zod'
import { create } from 'zustand'
import { installedLights } from './installed'
import { isStringLight, LightSettings, type StringLightNode as Light } from './schema'

export const channels = ['color', 'brightness', 'effect'] as const
export type Channel = (typeof channels)[number]
const fields = {
  color: ['colors', 'colorRule', 'blockSize'],
  brightness: ['brightness'],
  effect: ['effect', 'effectSpeed', 'blinkShare', 'playbackRate'],
} as const
type Patch = Partial<LightSettings>
const style = z.object({
  color: LightSettings.pick({ colors: true, colorRule: true, blockSize: true }).optional(),
  brightness: LightSettings.pick({ brightness: true }).optional(),
  effect: LightSettings.pick({
    effect: true,
    effectSpeed: true,
    blinkShare: true,
    playbackRate: true,
  }).optional(),
})
const layerSchema = z.object({
  id: z.string().min(1),
  name: z.string().trim().min(1).max(48),
  links: style,
  locked: z.boolean().optional(),
})
const membership = z.object({
  id: z.string().optional(),
  base: style,
  locked: z.boolean().optional(),
})
export type Layer = z.infer<typeof layerSchema>
type Member = z.infer<typeof membership>
type Graph = Readonly<Record<string, AnyNode>>
type Layers = {
  site?: AnyNode
  groups: Layer[]
  byId: Map<string, Layer>
  members: Map<string, Light[]>
}
const cache = new WeakMap<Graph, Layers>()
const saved = new WeakMap<Light, Member>()
export function member(light: Light): Member {
  let v = saved.get(light)
  if (!v) {
    v = membership.safeParse(light.metadata?.strandLayer).data ?? { base: {} }
    saved.set(light, v)
  }
  return v
}
export function layers(nodes: Graph = useScene.getState().nodes): Layers {
  let data = cache.get(nodes)
  if (data) return data
  const site = Object.values(nodes).find((n) => n.type === 'site')
  const groups = z.array(layerSchema).safeParse(site?.metadata?.strandLayers).data ?? []
  const byId = new Map(groups.map((g) => [g.id, g]))
  const members = new Map<string, Light[]>(groups.map((g) => [g.id, []]))
  for (const light of installedLights(nodes).all) {
    const id = member(light).id
    if (id) members.get(id)?.push(light)
  }
  data = { site, groups, byId, members }
  cache.set(nodes, data)
  return data
}
export function layerOf(l: Light, data = layers()) {
  return data.byId.get(member(l).id ?? '')
}
export function locked(l: Light, data = layers()) {
  return !!(member(l).locked || layerOf(l, data)?.locked)
}
export function follows(l: Light, k: Channel) {
  return !!member(l).base[k]
}
export function part(s: Patch, k: Channel): Patch {
  const data: Patch = Object.fromEntries(fields[k].map((f) => [f, s[f]]))
  if (k === 'effect') data.blinkShare ??= 1
  return data
}
function changed(a: Patch, b: Patch, k: Channel) {
  return fields[k].some(
    (f) =>
      f in b &&
      (f === 'blinkShare'
        ? (a[f] ?? 1) !== (b[f] ?? 1)
        : JSON.stringify(a[f]) !== JSON.stringify(b[f])),
  )
}
function withMember(l: Light, m: Member): Light {
  const metadata = { ...l.metadata }
  if (m.id || m.locked) metadata.strandLayer = m
  else delete metadata.strandLayer
  return { ...l, metadata }
}
export function join(l: Light, g?: Layer): Light {
  if (member(l).id === g?.id) return l
  let next = { ...l }
  const base: Member['base'] = {}
  if (g)
    for (const k of channels)
      if (g.links[k]) {
        Object.assign(base, { [k]: part(l, k) })
        Object.assign(next, g.links[k])
      }
  return withMember(next, { id: g?.id, base, locked: member(l).locked })
}
export function independent(l: Light, next: Light, explicit?: Patch): Light {
  const m = member(l)
  if (!m.id) return next
  const base = { ...m.base }
  for (const k of channels)
    if (base[k] && (changed(l, next, k) || (explicit && fields[k].some((f) => f in explicit))))
      delete base[k]
  return withMember(next, { ...m, base })
}
function commit(rows: Light[], groups?: Layer[]) {
  const scene = useScene.getState()
  if (scene.readOnly) throw Error('当前场景为只读。')
  const updates: { id: AnyNodeId; data: Partial<AnyNode> }[] = rows.map((l) => ({
    id: l.id as AnyNodeId,
    data: l as unknown as Partial<AnyNode>,
  }))
  if (groups) {
    const site = layers().site
    if (!site) throw Error('找不到当前场景。')
    updates.push({ id: site.id, data: { metadata: { ...site.metadata, strandLayers: groups } } })
  }
  if (updates.length) scene.updateNodes(updates)
}
function current(rows: readonly Light[]) {
  const { nodes } = useScene.getState()
  return [...new Set(rows.map((l) => l.id))].map((id) => {
    const l: unknown = nodes[id as AnyNodeId]
    if (!isStringLight(l)) throw Error('所选灯串已改变，请重新选择。')
    return l
  })
}
function requireGroup(id: string) {
  const layer = layers().byId.get(id)
  if (!layer) throw Error('请重新选择灯组。')
  return layer
}
export function organize(rows: readonly Light[], target: { name: string } | { id?: string }) {
  const list = current(rows).filter((l) => !locked(l))
  const fresh = 'name' in target
  const layer = fresh
    ? layerSchema.parse({ id: crypto.randomUUID(), name: target.name, links: {} })
    : target.id
      ? requireGroup(target.id)
      : undefined
  if (layer?.locked) throw Error('请先解锁灯组。')
  if (rows.length && !list.length) throw Error('请先解锁灯串。')
  commit(
    list.map((l) => join(l, layer)),
    fresh && layer ? [layer, ...layers().groups] : undefined,
  )
  return layer?.id
}
export function manageGroup(
  id: string,
  change: { name: string } | { locked: boolean } | 'dissolve',
) {
  const g = requireGroup(id)
  const { groups } = layers()
  if (g.locked && (change === 'dissolve' || !('locked' in change))) throw Error('请先解锁灯组。')
  if (change === 'dissolve') {
    const rows = Object.values(useScene.getState().nodes as Record<string, unknown>)
      .filter(isStringLight)
      .filter((l) => member(l).id === id)
    commit(
      rows.map((l) => join(l)),
      groups.filter((x) => x !== g),
    )
  } else
    commit(
      [],
      groups.map((x) => (x === g ? layerSchema.parse({ ...g, ...change }) : x)),
    )
}
export function lockLights(rows: readonly Light[], value: boolean) {
  commit(
    current(rows)
      .filter((l) => !layerOf(l)?.locked)
      .map((l) => withMember(l, { ...member(l), locked: value })),
  )
}
function follow(l: Light, k: Channel, value: Patch | undefined, restore = false) {
  const m = member(l),
    base = { ...m.base },
    before = base[k]
  if (value && !before) Object.assign(base, { [k]: part(l, k) })
  if (!value) delete base[k]
  return withMember({ ...l, ...(value ?? (restore ? before : undefined)) }, { ...m, base })
}
export function followGroup(l: Light, k: Channel) {
  const [row] = current([l])
  if (!row || locked(row)) return
  const link = layerOf(row)?.links[k]
  if (link) commit([follow(row, k, follows(row, k) ? undefined : link)])
}
export function editGroup(id: string, k: Channel, patch: Patch | null, resync = false) {
  const g = requireGroup(id),
    { groups, members } = layers()
  if (g.locked) throw Error('请先解锁灯组。')
  const rows = members.get(id) ?? [],
    before = g.links[k],
    links = { ...g.links }
  const sample = rows.find((l) => !locked(l)) ?? rows[0]
  if (patch) {
    const source = before ?? sample
    if (!source) throw Error('请先在组内装灯。')
    Object.assign(links, { [k]: part({ ...source, ...patch }, k) })
  } else delete links[k]
  const next = layerSchema.parse({ ...g, links })
  const updates = rows.flatMap((l) => {
    if (!patch) return follows(l, k) ? [follow(l, k, undefined, !locked(l))] : []
    if (locked(l)) return follows(l, k) ? [follow(l, k, undefined)] : []
    if (before && !resync && !follows(l, k)) return []
    return [follow(l, k, next.links[k])]
  })
  commit(
    updates,
    groups.map((x) => (x === g ? next : x)),
  )
}
export function batchLighting(rows: readonly Light[], patch: Patch) {
  const targets = current(rows).filter((l) => !locked(l))
  const ids = new Set(targets.map((l) => l.id))
  const { groups, members } = layers()
  const complete = new Set<string>()
  const next = groups.map((g) => {
    const all = members.get(g.id)!
    if (!all.length || !all.every((l) => ids.has(l.id))) return g
    const links = { ...g.links }
    for (const k of channels)
      if (links[k] && fields[k].some((f) => f in patch)) {
        Object.assign(links, { [k]: part({ ...links[k], ...patch }, k) })
        complete.add(g.id)
      }
    return { ...g, links }
  })
  commit(
    targets.map((l) => {
      const n = { ...l, ...patch }
      return complete.has(member(l).id ?? '') ? n : independent(l, n, patch)
    }),
    complete.size ? next : undefined,
  )
}
export const useLayerView = create(() => ({
  tab: 'install' as import('./strand-tabs').StrandTab,
  hostId: '',
  lastStrand: '' as number | string,
  hoverLine: -1 as number | string,
  review: -1 as number | string,
  open: false,
  requestGroup: false,
  multi: false,
  group: '',
  destination: '',
  solo: null as Set<string> | null,
  paused: false,
}))
export function installationGroup() {
  const id = useLayerView.getState().destination
  if (!id) return
  const g = requireGroup(id)
  if (g.locked) throw Error('请先解锁灯组。')
  return g
}
export function selectedGroup(rows: readonly Light[], id: string, data: Layers) {
  const all = data.members.get(id)
  return all && rows.length === all.length && rows.every((l) => member(l).id === id)
    ? data.byId.get(id)
    : undefined
}

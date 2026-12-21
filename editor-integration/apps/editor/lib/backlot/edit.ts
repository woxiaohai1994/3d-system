
import type { SlabNode, WallNode } from '@pascal-app/core/schema'
import { washSettings } from '@xiaohai/pascal-string-lights/wash-settings'
import type { Nodes } from './build'
import {
  type Channel,
  type District,
  type Entry,
  type Kind,
  type Lot,
  type Marker,
  type Plan,
  readPlan,
  seasonalLawns,
  seasonalLeaves,
  tag,
} from './catalog'
import { washRows } from './wash'

type Variant = Pick<Lot, 'shape' | 'festival' | 'paint' | 'roofFinish'> & {
  season: number
  kind: Kind
  district?: District
  design: number
}
export function variant(n?: Entry) {
  return n?.metadata?.variant as Variant | undefined
}

export function members(nodes: Nodes, root: string) {
  const entries: Entry[] = []
  const seen = new Set<string>()
  const stack = [root]
  while (stack.length) {
    const id = stack.pop()!
    if (seen.has(id)) continue
    seen.add(id)
    const n = nodes[id]
    if (!n) continue
    entries.push(n)
    for (const child of n.children ?? []) stack.push(child)
  }
  return entries
}

export function houseAttributes(plan: Plan, design: number) {
  const state = plan.lots[design]!
  const { shape, festival, paint, roofFinish } = state
  const variant: Variant = {
    kind: plan.kind,
    district: plan.district,
    design,
    shape,
    festival,
    paint,
    roofFinish,
    season: plan.season,
  }
  const wallWash = washSettings.parse({
    rows: washRows(plan.kind, design, shape === 'hip', plan.district),
    enabled: state.washEnabled,
    strength: state.washStrength,
    angle: state.washAngle,
    palette: state.wash,
    timed: true,
  })
  return { variant, wallWash }
}
function lightingGroups(role: string): Channel[] {
  if (role.startsWith('curtain')) return ['curtain']
  const groups: Record<string, Channel[]> = {
    roof: ['eave'],
    stageRoof: ['eave'],
    gable: ['eave'],
    hip: ['eave'],
    base: ['porch', 'column'],
    fence: ['fence'],
    stair: ['stair'],
    pavilion: ['gazebo'],
    landscape: ['bush', 'tree', 'crown'],
    facade: ['window'],
    upper: ['window'],
  }
  return groups[role] ?? []
}
export function partAttributes(n: Entry, part: Partial<Marker>) {
  const lightGroups = n.type === 'item' && part.role ? lightingGroups(part.role) : []
  return {
    ...(lightGroups.length ? { lightGroups } : {}),
    assemblyPart: part,
  }
}

// Translate the original site-wide settings once. Group membership thereafter follows the graph.
export function upgradeHomes<T extends { nodes: object; rootNodeIds: readonly string[] }>(
  graph: T,
): T {
  const nodes = graph.nodes as Nodes
  const site = nodes[graph.rootNodeIds[0] ?? '']
  const plan = readPlan(site)
  if (!site || !plan) return graph
  const upgraded = { ...nodes }
  const { backlot, ...metadata } = site.metadata
  upgraded[site.id] = {
    ...site,
    metadata: {
      ...metadata,
      legacySky: { hour: plan.hour, weather: plan.weather },
      snowCover: plan.snowCover ?? (plan.season === 3 ? 0.56 : 0),
    },
  }
  for (const id of site.children ?? []) {
    const house = nodes[id],
      design = house && tag(house)?.lot
    if (!house || house.type !== 'building' || design == null || !plan.lots[design]) continue
    const attrs = houseAttributes(plan, design)
    const entries = members(nodes, id)
    for (const n of entries) {
      const mark = tag(n)
      if (!mark) continue
      const { lot, ...part } = mark
      const { maple, ...other } = n.metadata
      upgraded[n.id] = {
        ...n,
        metadata: { ...other, ...partAttributes(n, part), ...(id === n.id ? attrs : {}) },
      }
    }
  }
  return { ...graph, nodes: upgraded }
}

type Edit = Partial<Pick<Variant, 'season' | 'festival' | 'paint' | 'roofFinish' | 'shape'>> & {
  pitch?: number
}
type Change = { id: string; data: Record<string, unknown> }
export function editBuilding(nodes: Nodes, building: Entry, edit: Edit): Change[] {
  const before = variant(building)
  if (!before) return []
  const { pitch, ...options } = edit
  const state = { ...before, ...options }
  const { season } = edit
  const metadata = { ...building.metadata, variant: state }
  const fixture = washSettings.safeParse(building.metadata.wallWash)
  if (edit.shape && fixture.success)
    Object.assign(metadata, {
      wallWash: {
        ...fixture.data,
        rows: washRows(state.kind, state.design, state.shape === 'hip', state.district),
      },
    })
  const changes: Change[] = [{ id: building.id, data: { metadata } }]
  const own = members(nodes, building.id)
  for (const n of own) {
    const mark = tag(n)
    if (!mark) continue
    const { role, shape, festival } = mark
    if (season !== undefined) {
      if (role === 'leaf')
        changes.push({
          id: n.id,
          data: { leafless: season === 3, leafColor: seasonalLeaves[season] },
        })
      if (role === 'lawn')
        changes.push({
          id: n.id,
          data: {
            slots: { ...(n as SlabNode).slots, surface: 'library:' + seasonalLawns[season] },
          },
        })
    }
    if (edit.festival !== undefined && festival !== undefined)
      changes.push({
        id: n.id,
        data: { visible: festival === state.festival && !mark.switchedOff },
      })
    if (edit.shape && shape && edit.shape !== before.shape)
      changes.push({
        id: n.id,
        data: {
          visible: shape === edit.shape,
        },
      })
    if (edit.roofFinish && n.type === 'roof')
      changes.push({ id: n.id, data: { topMaterialPreset: 'library:' + edit.roofFinish } })
    if (edit.paint) {
      if (n.type === 'wall' && role === 'facade')
        changes.push({
          id: n.id,
          data: { slots: { ...(n as WallNode).slots, exterior: 'library:' + edit.paint } },
        })
      if (n.type === 'roof')
        changes.push({ id: n.id, data: { edgeMaterialPreset: 'library:' + edit.paint } })
    }
    if (n.type !== 'roof-segment' || !n.parentId) continue
    const update =
      role === 'garage' && edit.shape
        ? { roofType: edit.shape }
        : role === 'main' && pitch !== undefined
          ? { pitch }
          : null
    if (!update) continue
    const roof = nodes[n.parentId]
    if (roof?.type !== 'roof') continue
    changes.push({ id: n.id, data: update })
  }
  return changes
}

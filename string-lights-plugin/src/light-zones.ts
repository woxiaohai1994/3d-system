import type { AnyNode } from '@pascal-app/core'
import { nodeLevelFrame, transformPoint } from '@pascal-app/core/procedural-items'
import { z } from 'zod'
import { LightZoneRef } from './light-zone-schema'
import { LightSettings, Vec3 } from './schema'

const shape = LightSettings.shape
const route = LightZoneRef.extend({
  rule: z.enum(['attach', 'clip', 'stake']),
  points: shape.points.unwrap(),
  closed: z.boolean().optional(),
}).strict()
const zoneSchema = z.discriminatedUnion('rule', [
  LightZoneRef.extend({
    rule: z.literal('wrap'),
    origin: Vec3,
    height: shape.height.unwrap(),
    radius: shape.radius.unwrap(),
    topRadius: shape.topRadius.unwrap().optional(),
    turns: shape.turns.unwrap(),
  }).strict(),
  LightZoneRef.extend({
    rule: z.literal('scatter'),
    origin: Vec3,
    region: shape.region.unwrap(),
    count: shape.count.unwrap(),
    depth: shape.depth.unwrap().optional(),
  }).strict(),
  route,
])
export type LightZone = z.infer<typeof zoneSchema>
export const LightZones = z
  .array(zoneSchema)
  .min(1)
  .superRefine((zones, ctx) => {
    const seen = new Set<string>()
    for (const [index, zone] of zones.entries()) {
      const error = (message: string) => ctx.addIssue({ code: 'custom', path: [index], message })
      if (seen.has(zone.id)) error('同一模型的安装区编号重复')
      seen.add(zone.id)
      if ('points' in zone) {
        const keys = zone.points.map((p) => p.join(','))
        if (keys.some((p, i) => p === keys[i - 1])) error('路径相邻点不能重合')
        if (zone.closed && (keys[0] === keys.at(-1) || new Set(keys).size < 3))
          error('闭环至少需要三个不同点，末尾勿重复起点')
      }
    }
  })

// A scene snapshot is immutable. Avoid validating the same authored path at every pointer move.
const cache = new WeakMap<object, LightZone[]>()
const empty: LightZone[] = []
export function readLightZones(host: unknown): LightZone[] {
  const h = host as
    | { type?: string; metadata?: { lightZones?: unknown }; asset?: { lightZones?: unknown } }
    | undefined
  if (h?.type !== 'item' && h?.type !== 'trees:tree') return empty
  const raw = h.metadata?.lightZones ?? (h.type === 'item' ? h.asset?.lightZones : undefined)
  if (!Array.isArray(raw)) return empty
  const previous = cache.get(raw)
  if (previous) return previous
  const result = LightZones.safeParse(raw)
  const zones = result.success ? result.data : empty
  cache.set(raw, zones)
  return zones
}
export function zoneAccepts(zone: Pick<LightZone, 'rule'>, fixture: LightSettings['fixture']) {
  if (zone.rule === 'clip' || zone.rule === 'stake') return fixture === zone.rule
  if (zone.rule === 'attach')
    return fixture === 'strand' || fixture === 'icicle' || fixture === 'curtain'
  return fixture === 'strand'
}

// Geometry, product and visible shape are independent. A curtain uses the same attachment as a strand.
export function installationRule(s: LightSettings): LightZone['rule'] {
  if (s.mode === 'wrap' || s.winding) return 'wrap'
  if (s.mode === 'scatter' || s.foliage) return 'scatter'
  if (s.fixture === 'clip' || s.fixture === 'stake') return s.fixture
  return 'attach'
}

export function zoneLayout(
  nodes: Readonly<Record<string, AnyNode>>,
  hostId: string,
  zone: LightZone,
): Partial<LightSettings> {
  const host = nodes[hostId]
  if (!host || (host.type !== 'item' && String(host.type) !== 'trees:tree'))
    throw Error('找不到对应的安装部件')
  const frame = nodeLevelFrame(hostId, nodes)
  const scale: Vec3 = host.type === 'item' ? host.scale : [1, 1, 1]
  // Unlike per-instance guides, asset guides are measured before catalogue corrections.
  const asset =
    host.type === 'item' && !host.metadata.lightZones && host.asset.lightZones ? host.asset : null
  const yaw = asset?.rotation[1] ?? 0
  const c = Math.cos(yaw)
  const s = Math.sin(yaw)
  const local = ([x, y, z]: Vec3): Vec3 => {
    if (!asset) return [x * scale[0], y * scale[1], z * scale[2]]
    const [w, h, d] = asset.scale
    return [
      (asset.offset[0] + x * w * c + z * d * s) * scale[0],
      (asset.offset[1] + y * h) * scale[1],
      (asset.offset[2] - x * w * s + z * d * c) * scale[2],
    ]
  }
  const { id, label, rule } = zone
  const common: Partial<LightSettings> = {
    lightZone: { id, label, rule },
    surfaceTargets: [hostId],
    curve: 'straight',
    sag: 0,
    closed: false,
    position: [0, 0, 0],
    rotation: [0, 0, 0],
    cableVisible: true,
    distribution: 'spacing',
    quickMount: undefined,
    scatterFrame: null,
    scatterAttachment: null,
  }
  if ('points' in zone) {
    const anchors = zone.points.map((p, index) => {
      const localPosition = local(p)
      return {
        nodeId: hostId,
        index,
        localPosition,
        referencePosition: transformPoint(frame, localPosition),
      }
    })
    return {
      ...common,
      mode: 'path',
      closed: zone.closed ?? false,
      points: anchors.map((a) => a.referencePosition),
      anchors,
    }
  }
  const origin = local(zone.origin)
  const position = transformPoint(frame, origin)
  const height =
    scale[1] * (asset?.scale[1] ?? 1) * (zone.rule === 'scatter' ? zone.region[1] : zone.height)
  const points: Vec3[] = [
    [0, 0, 0],
    [0, height, 0],
  ]
  if (zone.rule === 'scatter') {
    const angle = yaw + Math.atan2(frame.axes[2][0], frame.axes[2][2])
    return {
      ...common,
      mode: 'scatter',
      points,
      anchors: [],
      position,
      rotation: [0, angle, 0],
      region: zone.region.map((v, i) => v * scale[i as 0 | 1 | 2] * (asset?.scale[i] ?? 1)) as Vec3,
      regionShape: 'ellipsoid',
      depth: zone.depth ?? 0.22,
      minDistance: 0.055,
      count: zone.count,
      distribution: 'count',
      cableVisible: false,
    }
  }
  const radial = Math.min(scale[0] * (asset?.scale[0] ?? 1), scale[2] * (asset?.scale[2] ?? 1))
  return {
    ...common,
    mode: 'wrap',
    points,
    position,
    height,
    radius: zone.radius * radial,
    topRadius: (zone.topRadius ?? zone.radius) * radial,
    turns: zone.turns,
    orientation: 'tangent',
    anchors: points.map((referencePosition, index) => ({
      nodeId: hostId,
      index,
      referencePosition,
      localPosition: [origin[0], origin[1] + referencePosition[1], origin[2]],
    })),
  }
}

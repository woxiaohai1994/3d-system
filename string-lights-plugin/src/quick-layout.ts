import {
  type AnyNode,
  capturePointAttachment,
  getFenceCenterlineFrameAt,
  getFenceCenterlineLength,
  levelBaseElevationAt,
} from '@pascal-app/core'
import { nodeLevelFrame, transformPoint } from '@pascal-app/core/procedural-items'
import {
  getColumnShaftLayout,
  getSegments,
  getShaftScaleAt,
  getShaftSegmentCount,
  getShaftTwistRadians,
} from '@pascal-app/nodes/column-profile'
import { type BulbHead, outdoorSizes } from './appearance'
import { LightSettings, MAX_SUPPORTS, type Vec3 } from './schema'
import type { QuickMode } from './store'

export type Mount = NonNullable<LightSettings['quickMount']>
export function mountKind(host: unknown): Mount | undefined {
  const n = host as { type?: string; preset?: string; visible?: boolean } | undefined
  if (!n || n.visible === false) return
  switch (n.type) {
    case 'column':
    case 'door':
    case 'window':
    case 'fence':
      return n.type
    case 'trees:tree':
      return n.preset === 'bush' ? 'bush' : undefined
  }
}

export const bulbStyles = {
  s14: '爱迪生 S14',
  c9: '草莓 C9',
  c6: '小彩灯 C6',
  mini: '迷你灯',
  silver: '银线灯',
}
export function bulbLook(head: BulbHead, up = false): Partial<LightSettings> {
  return {
    asset: null,
    modelScale: 1,
    bulbHead: head,
    style: head === 's14' || head === 'c9' ? head : 'inline',
    bulbSize: outdoorSizes[head],
    arrangement: head === 's14' ? 'pendant' : head === 'silver' ? 'inline' : 'direct',
    orientation: head === 's14' ? 'down' : head === 'silver' ? 'tangent' : up ? 'up' : 'down',
    drop: head === 's14' ? 0.09 : 0,
  }
}
export function ropeSag(points: Vec3[], mode: QuickMode) {
  const [a, b] = points
  if (!a || !b || mode === 'straight') return 0
  return Math.max(
    0,
    Math.min(1.2, Math.hypot(b[0] - a[0], b[2] - a[2]) * 0.095, Math.min(a[1], b[1]) - 0.21),
  )
}
export function quickRope(mode: QuickMode, head: BulbHead) {
  return LightSettings.parse({
    ...bulbLook(head),
    curve: mode === 'straight' ? 'straight' : 'sag',
    colors: ['#ffbd66'],
    brightness: 2.2,
    spacing: head === 's14' ? 0.5 : head === 'c9' ? 0.3 : 0.14,
  })
}

// Local supports are captured as normal point attachments by commitLight.
// In particular the jambs end above the sill and never cross a doorway.
export function layoutOnHost(
  nodes: Record<string, AnyNode>,
  id: string,
  taut = false,
  minHeight = 0,
  turnsOverride?: number,
  lamp?: Pick<LightSettings, 'bulbSize' | 'cableRadius'>,
): LightSettings {
  const host = nodes[id]
  const quickMount = mountKind(host)
  if (!host || !quickMount) throw new Error('该物件没有布灯规则，请使用两点拉线。')
  const local: Vec3[] = []
  const settings = LightSettings.parse({
    ...bulbLook(quickMount === 'fence' ? 'c9' : 'mini', true),
    quickMount,
    surfaceTargets: [id],
    colors: ['#ffbd66'],
    brightness: 2.2,
    spacing: 0.125,
    curve: 'straight',
  })
  if (quickMount === 'bush') {
    const { position, height } = host as unknown as { position: Vec3; height: number }
    const h = Math.min(60, Math.max(0.05, height))
    return LightSettings.parse({
      ...settings,
      mode: 'scatter',
      distribution: 'count',
      count: Math.min(400, Math.max(12, Math.round(h * h * 76))),
      region: [h * 1.23, h * 0.94, h * 1.23],
      position,
      depth: 0.14,
      minDistance: 0.065,
      cableVisible: false,
    })
  }
  if (host.type === 'column') {
    const { shaftY, shaftHeight } = getColumnShaftLayout(host)
    const inset = Math.min(shaftHeight * 0.1, 0.045)
    const start = Math.max(minHeight, shaftY + inset)
    const end = shaftY + shaftHeight - inset
    if (start >= end) throw new Error('柱身没有足够的空间布灯。')
    const turns = Math.min(18, Math.max(1, turnsOverride ?? Math.round((end - start) / 0.245)))
    const round = host.crossSection !== 'square' && host.crossSection !== 'rectangular'
    const count = getShaftSegmentCount(host)
    const sides = getSegments(host)
    const samples = round ? (sides * turns < MAX_SUPPORTS ? sides : 24) : 16
    const steps = turns * samples
    const clearance =
      Math.max((lamp ?? settings).bulbSize / 2, (lamp ?? settings).cableRadius) + 0.001
    // Space height by distance around the perimeter. Equal increments at
    // corner samples make the long faces look horizontal on narrow posts.
    const halfX = host.width / 2,
      halfZ = host.depth / 2
    const fillet = Math.min(0.9 * halfX, 0.9 * halfZ, host.shaftCornerRadius ?? 0.035)
    const arc = ((fillet + clearance) * Math.PI) / 2
    const faceX = 2 * (halfX - fillet),
      faceZ = 2 * (halfZ - fillet)
    const perimeter = 4 * arc + 2 * (faceX + faceZ)
    for (let i = 0; i <= steps; i++) {
      const qtr = Math.floor((i % samples) / 4)
      const along =
        (qtr + (i % 4) / 3) * arc + Math.ceil(qtr / 2) * faceX + Math.floor(qtr / 2) * faceZ
      const u = round ? i / steps : (Math.floor(i / samples) + along / perimeter) / turns
      const y = start + (end - start) * u
      const t = (y - shaftY) / shaftHeight
      const slice = Math.min(count - 1, Math.floor(t * count))
      const scale = getShaftScaleAt(host, (slice + 0.5) / count)
      const twist = getShaftTwistRadians(host, slice)
      if (round) {
        const angle = (i * Math.PI * 2) / samples - twist
        const radius = host.radius * scale
        // Inscribe the actual polygon, including the flat faces on octagonal columns.
        const r =
          samples === sides
            ? radius + clearance / Math.cos(Math.PI / samples)
            : (radius + clearance) / Math.cos(Math.PI / samples)
        local.push([r * Math.cos(angle), y, r * Math.sin(angle)])
      } else {
        const x = halfX * scale,
          z = halfZ * scale
        const corner = fillet * scale
        const q = qtr
        const a = (q * Math.PI) / 2 + ((i % 4) * Math.PI) / 6
        const r = (corner + clearance) / Math.cos(Math.PI / 12)
        const dx = (q === 0 || q === 3 ? 1 : -1) * (x - corner) + Math.cos(a) * r
        const dz = (q < 2 ? 1 : -1) * (z - corner) + Math.sin(a) * r
        local.push([
          dx * Math.cos(twist) + dz * Math.sin(twist),
          y,
          dz * Math.cos(twist) - dx * Math.sin(twist),
        ])
      }
    }
    settings.orientation = 'tangent'
  } else if (host.type === 'door' || host.type === 'window') {
    const wall = host.parentId ? nodes[host.parentId] : null
    const reverse =
      wall?.type === 'wall' &&
      wall.frontSide !== 'exterior' &&
      (wall.backSide === 'exterior' || host.side === 'back')
    const face = reverse || (wall?.type !== 'wall' && host.side === 'back') ? -1 : 1
    const z =
      face *
      (Math.max(host.frameDepth, wall?.type === 'wall' ? (wall.thickness ?? 0.15) : 0) / 2 + 0.055)
    const w = host.width / 2 + 0.045,
      top = host.height / 2 + 0.045
    const bottom = host.type === 'door' ? -host.height / 2 + 0.09 : -top
    local.push([-w, bottom, z], [-w, top, z], [w, top, z], [w, bottom, z])
    settings.closed = host.type === 'window'
  } else if (host.type === 'fence') {
    const slab = host.supportSlabId ? nodes[host.supportSlabId] : null
    const lift =
      slab?.type === 'slab' && slab.parentId === host.parentId
        ? slab.elevation
        : levelBaseElevationAt(nodes, host.parentId ?? '', ...host.start)
    const y = lift + (host.supportOffset ?? 0) + host.height - 0.045
    const offset = Math.max(host.postSize, host.thickness) / 2 + 0.04
    const length = getFenceCenterlineLength(host)
    if (length < 0.01) throw new Error('栅栏太短，无法布灯。')
    const curved = !!host.path?.length || !!host.curveOffset
    const sub = curved ? 8 : 1
    const spans = Math.max(
      1,
      Math.min(
        Math.floor((MAX_SUPPORTS - 1) / sub),
        Math.floor(length / Math.max(0.2, host.postSpacing, host.postSize * 1.4)),
      ),
    )
    const sag = taut ? 0 : Math.min(0.45, (length / spans) * 0.14, host.height * 0.34)
    settings.curve = curved || taut ? 'straight' : 'sag'
    settings.spacing = 0.25
    settings.sag = sag
    settings.orientation = 'down'
    for (let i = 0; i <= spans * sub; i++) {
      const { point, normal } = getFenceCenterlineFrameAt(host, i / (spans * sub))
      const t = (i % sub) / sub
      local.push([
        point.x + normal.x * offset,
        y - 4 * t * (1 - t) * sag,
        point.y + normal.y * offset,
      ])
    }
  }
  const frame = nodeLevelFrame(id, nodes)
  const points = local.map((p) => transformPoint(frame, p))
  return LightSettings.parse({
    ...settings,
    points,
    anchors: local.map((localPosition, index) => ({
      nodeId: id,
      index,
      localPosition,
      referencePosition: points[index],
      ...(host.type === 'column'
        ? { attachment: capturePointAttachment(host, localPosition, nodes) }
        : {}),
    })),
  })
}

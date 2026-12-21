import {
  type AnyNode,
  type ColumnNode,
  capturePointAttachment,
  exposedHeightRange,
  fitBezierPath,
  sceneRegistry,
} from '@pascal-app/core'
import { nodeLevelFrame, transformPoint } from '@pascal-app/core/procedural-items'
import {
  getColumnShaftLayout,
  getSegments,
  getShaftScaleAt,
  getShaftSegmentCount,
  getShaftTwistRadians,
} from '@pascal-app/nodes/column-profile'
import { mountedParts } from '@pascal-app/viewer'
import { Vector3 } from 'three'
import { type BulbHead, heads, cableSpec, wrapRise } from './appearance'
import { surfaceOffset } from './bulb-shape'
import { fenceGuide, sideSeat } from './fence-guide'
import { type FrameRange, frameGuide } from './frame-guide'
import { pavilionSection } from './pavilion'
import { layoutRailRun } from './rail-run'
import { LightSettings, MAX_SUPPORTS, type Vec3 } from './schema'

export { captureLightAttachments } from './attachment'
export { readLightZones, zoneLayout } from './light-zones'

export type Mount = NonNullable<LightSettings['quickMount']>
export function mountKind(host: unknown): Mount | undefined {
  const n = host as
    | {
        id?: string
        type?: string
        preset?: string
        visible?: boolean
        asset?: { id?: string; name?: string; src?: string; tags?: string[] }
        name?: string
      }
    | undefined
  if (!n || n.visible === false) return
  switch (n.type) {
    case 'wall':
      return 'wall'
    case 'slab':
      return 'path'
    case 'roof':
    case 'roof-segment':
      return 'eave'
    case 'column':
    case 'door':
    case 'window':
    case 'fence':
      return n.type
    case 'trees:tree':
      return n.preset === 'bush' ? 'bush' : 'tree'
    case 'item': {
      if (n.id && sceneRegistry.nodes.get(n.id)?.userData.decorationGuide) return 'rim'
      if (pavilionSection(n.asset?.id ?? '')) return 'gazebo'
      const key = [n.asset?.id, n.asset?.name, n.name, n.asset?.tags].join(' ')
      if (/花环|花圈|wreath/i.test(key)) return 'wreath'
      if (/圣诞树|装饰松树|christmas.tree|\b(fir|pine)\b/i.test(key)) return 'tree'
      if (/藤条|藤蔓|花藤|garland|vine\b/i.test(key)) return 'vine'
      if (/灌木|绿篱|hedge|bush|shrub/i.test(key)) return 'bush'
    }
  }
}

export const bulbStyles = {
  s14: '爱迪生 S14',
  c9: 'C9',
  c6: '小彩灯 C6',
  mini: '裸灯串',
}
export function bulbLook(head: BulbHead, up = false): Partial<LightSettings> {
  return {
    asset: null,
    modelScale: 1,
    ...cableSpec(head),
    bulbHead: head,
    bulbSize: heads[head].size,
    orientation: head === 's14' ? 'down' : up ? 'up' : 'down',
    drop: 0,
  }
}
export function shaftRange(host: ColumnNode) {
  const { shaftY, shaftHeight } = getColumnShaftLayout(host)
  const inset = Math.min(shaftHeight * 0.1, 0.045)
  return { bottom: shaftY + inset, span: shaftHeight - 2 * inset }
}
// Local supports are captured as normal point attachments by commitLight.
// In particular the jambs end above the sill and never cross a doorway.
export function layoutOnHost(
  nodes: Record<string, AnyNode>,
  id: string,
  taut = false,
  minHeight = 0,
  turnsOverride?: number,
  lamp?: Pick<LightSettings, 'bulbSize' | 'cableRadius'> & { pitch?: number; drop?: number },
  winding?: LightSettings['winding'],
  opening?: {
    range: FrameRange
    clip: boolean
    side?: number
    frameSeat?: LightSettings['frameSeat']
    railSeat?: LightSettings['railSeat']
  },
): LightSettings {
  const host = nodes[id]
  const quickMount = mountKind(host)
  if (!host || !quickMount) throw new Error('该物件没有布灯规则，请使用贝塞尔路径。')
  if (quickMount === 'rim') throw new Error('请在场景中点选物品外沿。')
  if (quickMount === 'gazebo') throw new Error('请在三维场景中选取横梁。')
  if (['tree', 'bush', 'wreath', 'vine', 'wall', 'eave', 'path'].includes(quickMount))
    throw new Error('请在三维场景中选取枝叶。')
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
  if (host.type === 'column') {
    const { shaftY, shaftHeight } = getColumnShaftLayout(host)
    const range = shaftRange(host)
    const round = host.crossSection !== 'square' && host.crossSection !== 'rectangular'
    const pad = Math.max(0.02, (lamp ?? settings).bulbSize) + 0.012 + (lamp?.drop ?? 0)
    const [low, high] = winding
      ? [range.bottom + range.span * winding.bottom, range.bottom + range.span * winding.top]
      : exposedHeightRange(
          nodeLevelFrame(id, nodes).position,
          range.bottom,
          range.bottom + range.span,
          (round ? host.radius : Math.hypot(host.width, host.depth) / 2) + pad,
          pad,
          mountedParts(host.parentId, nodes),
        )
    const start = Math.max(minHeight, low)
    const end = high
    if (start >= end) throw new Error('柱身没有足够的空间布灯。')
    const turns = Math.min(
      18,
      Math.max(1, Math.round(winding?.turns ?? turnsOverride ?? (end - start) / 0.245)),
    )
    const reverse = winding?.reverse ?? false
    settings.winding = {
      bottom: Math.max(0, (start - range.bottom) / range.span),
      seated: true,
      top: Math.min(1, (end - range.bottom) / range.span),
      turns,
      reverse,
      style: winding?.style,
    }
    const count = getShaftSegmentCount(host)
    const sides = getSegments(host)
    const samples = round ? (sides * turns < MAX_SUPPORTS ? sides : 24) : 16
    const steps = turns * samples
    const clearance = (lamp ?? settings).cableRadius * 0.65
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
      const y = start + (end - start) * wrapRise(u, turns, winding?.style === 'level')
      const t = (y - shaftY) / shaftHeight
      const slice = Math.min(count - 1, Math.floor(t * count))
      const scale = getShaftScaleAt(host, (slice + 0.5) / count)
      const twist = getShaftTwistRadians(host, slice)
      if (round) {
        const angle = ((reverse ? -1 : 1) * (i * Math.PI * 2)) / samples - twist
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
        const dz = (reverse ? -1 : 1) * ((q < 2 ? 1 : -1) * (z - corner) + Math.sin(a) * r)
        local.push([
          dx * Math.cos(twist) + dz * Math.sin(twist),
          y,
          dz * Math.cos(twist) - dx * Math.sin(twist),
        ])
      }
    }
    settings.orientation = 'tangent'
  } else if (host.type === 'door' || host.type === 'window') {
    const { path } = frameGuide(
      nodes,
      host,
      opening?.range ?? 'outline',
      lamp ? lamp.bulbSize / 2 : surfaceOffset(settings, new Vector3(0, 0, 1)),
      opening?.clip,
      opening?.side,
      opening?.frameSeat,
      lamp?.cableRadius ?? settings.cableRadius,
    )
    return LightSettings.parse({
      ...settings,
      ...path,
      cableRadius: lamp?.cableRadius ?? settings.cableRadius,
    })
  } else if (host.type === 'fence') {
    const side = opening?.side === -1 ? -1 : 1
    const seat = opening?.railSeat ?? sideSeat(host, side)
    settings.fenceSide = seat.cross === 0 ? side : seat.cross < 0 ? -1 : 1
    settings.railSeat = seat
    const radius = lamp?.cableRadius ?? settings.cableRadius
    const clearance = Math.max(0.04, (lamp?.bulbSize ?? 0) / 2)
    if (seat.run) {
      const path = layoutRailRun(nodes, host, seat, radius, clearance, taut)
      const run = path.railSeat.run
      const pitch = lamp?.pitch
      if (run.phase && !path.closed && pitch && Math.abs(run.shift) > pitch / 2)
        run.shift -= pitch * Math.floor(run.shift / pitch + 0.5)
      return LightSettings.parse({ ...settings, ...path, spacing: 0.25, orientation: 'down' })
    }
    const { length, rail, curved, breaks } = fenceGuide(nodes, host, seat, radius, clearance)
    // A sagging span is only free to hang beside the support.
    if (Math.abs(seat.cross) < 2) taut = true
    const spans = Math.max(
      1,
      Math.min(
        MAX_SUPPORTS - 1,
        Math.max(
          (host.path?.length ?? 1) - 1,
          Math.floor(length / Math.max(0.2, host.postSpacing, host.postSize * 1.4)),
        ),
      ),
    )
    settings.curve = taut ? (curved ? 'bezier' : 'straight') : 'sag'
    settings.spacing = 0.25
    settings.sag = taut ? 0 : Math.min(0.45, (length / spans) * 0.14, host.height * 0.34)
    settings.orientation = 'down'
    // Preserve the mounting rail in XZ. Sag stays editable and is applied
    // once, by the same span evaluator as a manually drawn strand.
    const stops =
      taut && breaks && breaks.length <= MAX_SUPPORTS
        ? breaks
        : Array.from({ length: spans + 1 }, (_, i) => i / spans)
    if (curved) {
      const guide = fitBezierPath(rail, stops)
      local.push(...guide.points)
      settings.tangents = guide.tangents
    } else local.push(...stops.map(rail))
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

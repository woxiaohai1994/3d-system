import { capturePointAttachment } from '@pascal-app/core'
import {
  getRoofSegmentSurfaceY,
  getRoofSegmentVisibleTopBounds,
  type RoofNode,
  type RoofSegmentNode,
} from '@pascal-app/core/schema'
import { bulbLook } from './quick-layout'
import { isStringLight, StringLightNode, type Vec3 as Vec } from './schema'

type P2 = [number, number]
type Nodes = Record<string, { id: string; type: string; parentId: string | null; visible: boolean }>
export const sides = ['前檐', '右檐', '后檐', '左檐'] as const
export function eaveBinding(roof: RoofNode, seg: RoofSegmentNode, side = 0) {
  const b = getRoofSegmentVisibleTopBounds(seg)
  // Map the requested facade to the nearest edge in the segment's frame.
  const face = (((side - Math.round((roof.rotation + seg.rotation) / (Math.PI / 2))) % 4) + 4) % 4
  const x = face === 3 ? b.minX : b.maxX
  const z = face === 2 ? b.minZ : b.maxZ
  const edge: P2[] =
    face % 2 === 0
      ? [
          [b.minX, z],
          [b.maxX, z],
        ]
      : [
          [x, b.minZ],
          [x, b.maxZ],
        ]
  if (face % 2 === 1 && seg.roofType === 'gable' && b.minZ < 0 && b.maxZ > 0)
    edge.splice(1, 0, [x, 0])
  const local = edge.map(([x, z]): Vec => [x, getRoofSegmentSurfaceY(seg, x, z) + 0.01, z])
  const points = local.map(([x, y, z]): Vec => {
    const cs = Math.cos(seg.rotation),
      sn = Math.sin(seg.rotation)
    const sx = seg.position[0] + x * cs + z * sn,
      sz = seg.position[2] + z * cs - x * sn
    const c = Math.cos(roof.rotation),
      s = Math.sin(roof.rotation)
    return [
      roof.position[0] + sx * c + sz * s,
      roof.position[1] + seg.position[1] + y,
      roof.position[2] + sz * c - sx * s,
    ]
  })
  const anchors = local.map((p, i) => ({
    index: i,
    nodeId: seg.id,
    localPosition: p,
    referencePosition: points[i]!,
    attachment: capturePointAttachment(seg, p, { [seg.id]: seg }),
  }))
  return { points, anchors }
}

// Adding to an existing scene is opt-in, limited to selected roofs or one level.
// Existing light paths (including hidden ones) are never duplicated or reset.
export function missingEaves(nodes: Nodes, levelId: string | null, selected: string[], side = 0) {
  const all = Object.values(nodes)
  const bound = new Set<string>()
  for (const raw of all) {
    if (!isStringLight(raw)) continue
    for (let i = 1; i < raw.anchors.length; i++) {
      const a = raw.anchors[i - 1]!,
        b = raw.anchors[i]!
      const seg = nodes[a.nodeId] as RoofSegmentNode | undefined
      if (!seg || seg.type !== 'roof-segment' || b.nodeId !== a.nodeId || !seg.parentId) continue
      const roof = nodes[seg.parentId] as RoofNode | undefined
      if (roof?.type !== 'roof') continue
      const bounds = getRoofSegmentVisibleTopBounds(seg)
      const edges = [bounds.maxZ, bounds.maxX, bounds.minZ, bounds.minX]
      edges.forEach((edge, face) => {
        const axis = face % 2 ? 0 : 2
        if (
          Math.abs(a.localPosition[axis] - edge) > 0.05 ||
          Math.abs(b.localPosition[axis] - edge) > 0.05 ||
          Math.abs(a.localPosition[2 - axis]! - b.localPosition[2 - axis]!) < 0.001
        )
          return
        const side =
          (face + (Math.round((roof.rotation + seg.rotation) / (Math.PI / 2)) % 4) + 4) % 4
        bound.add(seg.id + '@' + side)
      })
    }
  }
  const specific = selected.some((id) => ['roof', 'roof-segment'].includes(nodes[id]?.type ?? ''))
  const result: StringLightNode[] = []
  for (const n of all) {
    if (n.type !== 'roof-segment' || !n.parentId || !n.visible) continue
    const roof = nodes[n.parentId] as RoofNode | undefined
    if (!roof?.visible || !roof.parentId || roof.type !== 'roof') continue
    if (
      specific ? !selected.includes(roof.id) && !selected.includes(n.id) : roof.parentId !== levelId
    )
      continue
    const seg = n as RoofSegmentNode
    if (!['hip', 'gable', 'shed', 'flat'].includes(seg.roofType)) continue
    for (const index of side === 4 ? [0, 1, 2, 3] : [side]) {
      if (bound.has(n.id + '@' + index)) continue
      result.push(
        StringLightNode.parse({
          name: (roof.name || '屋顶') + ' · ' + sides[index] + ' C9',
          ...bulbLook('c9', true),
          curve: 'straight',
          parentId: roof.parentId,
          spacing: 0.3,
          brightness: 2.2,
          colors: ['#ffda93'],
          ...eaveBinding(roof, seg, index),
          metadata: { lighting: { side: index, channel: 'eave' } },
        }),
      )
    }
  }
  return result
}

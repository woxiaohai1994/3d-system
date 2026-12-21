import { type AnyNode } from '@pascal-app/core'
import { nodeLevelFrame, transformPoint } from '@pascal-app/core/procedural-items'
import type { RoofNode, RoofSegmentNode } from '@pascal-app/core/schema'
import { captureLightAttachments } from './attachment'
import { defaultBoundary, roofOutline } from './boundary-layout'
import { bulbLook } from './quick-layout'
import { eaveIntervals, roofIslands, roofRuns } from './roof-perimeter'
import { isStringLight, StringLightNode, type Vec3 as Vec } from './schema'

type Nodes = Record<string, AnyNode>
export const sides = ['前檐', '右檐', '后檐', '左檐'] as const
// Adding to an existing scene is opt-in, limited to selected roofs or one level.
// Existing light paths (including hidden ones) are never duplicated or reset.
export function missingEaves(nodes: Nodes, levelId: string | null, selected: string[], side = 0) {
  const all = Object.values(nodes)
  const occupied = new Map<string, { a: Vec; b: Vec; offset?: number; normal?: Vec }[]>()
  for (const raw of all as unknown[]) {
    if (!isStringLight(raw)) continue
    for (let i = 0; i < raw.anchors.length - (raw.closed ? 0 : 1); i++) {
      const a = raw.anchors[i]!,
        b = raw.anchors[(i + 1) % raw.anchors.length]!
      // A free knot or another object between two clips breaks the run.
      if (b.index !== (a.index + 1) % raw.points.length) continue
      if (nodes[a.nodeId]?.type !== 'roof-segment' || nodes[b.nodeId]?.type !== 'roof-segment')
        continue
      const spans = occupied.get(a.nodeId) ?? []
      spans.push({
        a: transformPoint(nodeLevelFrame(a.nodeId, nodes), a.localPosition),
        b: transformPoint(nodeLevelFrame(b.nodeId, nodes), b.localPosition),
        offset: raw.quickMount === 'eave' ? raw.boundary?.distance : undefined,
        normal: a.normal,
      })
      occupied.set(a.nodeId, spans)
    }
  }
  const groups = new Map<string, ReturnType<typeof roofIslands>>()
  const seen = new Set<ReturnType<typeof roofRuns>>()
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
    if (seg.metadata?.isGhostPreview) continue
    const islands = groups.get(roof.id) ?? roofIslands(nodes, seg.id)
    groups.set(roof.id, islands)
    const runs = roofRuns(nodes, seg.id, islands)
    if (seen.has(runs)) continue
    seen.add(runs)
    const exposed = eaveIntervals(nodes, runs, defaultBoundary.distance)
    for (const [i, run] of runs.entries()) {
      if (exposed && !exposed[i]!.intervals.length) continue
      const id = run.host.s.id
      if (specific && !selected.includes(roof.id) && !selected.includes(id)) continue
      const [x, z] = run.normal
      const index = (Math.round(Math.atan2(x, z) / (Math.PI / 2)) + 4) % 4
      if (side !== 4 && side !== index) continue
      const length = Math.hypot(run.b[0] - run.a[0], run.b[1] - run.a[1])
      const along = (p: Vec) => (p[0] - run.a[0]) * z - (p[2] - run.a[1]) * x
      const distance = (p: Vec) => (p[0] - run.a[0]) * x + (p[2] - run.a[1]) * z
      if (
        occupied.get(id)?.some(({ a, b, offset, normal }) => {
          // Manual continuation releases the boundary, but the retained
          // supports still describe a row parallel to its outward face.
          const sameFace = normal && normal[0] * x + normal[2] * z > 0.99
          const inset = offset ?? (sameFace ? Math.max(0, distance(a)) : 0)
          if (Math.abs(distance(a) - inset) > 0.05 || Math.abs(distance(b) - inset) > 0.05)
            return false
          const lo = Math.min(along(a), along(b)),
            hi = Math.max(along(a), along(b))
          return Math.min(hi, length) - Math.max(lo, 0) > 0.001
        })
      )
        continue
      result.push(
        captureLightAttachments(
          StringLightNode.parse({
            name: (roof.name || '屋顶') + ' · ' + sides[index] + ' C9',
            ...bulbLook('c9', true),
            curve: 'straight',
            parentId: roof.parentId,
            spacing: 0.3,
            brightness: 2.2,
            colors: ['#ffda93'],
            fixture: 'clip',
            clipAngle: 0,
            clipMount: 'edge',
            quickMount: 'eave',
            ...roofOutline(nodes, id, { ...defaultBoundary, range: 'edge', edge: i }, runs).path,
            metadata: { lighting: { side: index, channel: 'eave' } },
          }),
          nodes,
        ),
      )
    }
  }
  return result
}

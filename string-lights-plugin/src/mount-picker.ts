import {
  type AnyNodeId,
  capturePointAttachment,
  getFenceCenterlineFrameAt,
  getWallChordFrame,
  resolveLevelId,
  sceneRegistry,
  useScene,
} from '@pascal-app/core'
import { nearestSurfaceEdges } from '@pascal-app/editor/surfaces'
import type { ModelSurfaceHit } from '@pascal-app/viewer'
import { type Matrix4, Vector3 } from 'three'
import { fenceTop, type RailSeat } from './fence-guide'
import { isFoliage } from './foliage'
import { buildCable, cableRuns } from './layout'
import { surfaceOffset } from './placement-check'
import { initialBoundary, prepareHost } from './quick-install'
import { type Mount, mountKind } from './quick-layout'
import { eaveRun, roofIslands } from './roof-perimeter'
import type { LightSettings, Vec3 } from './schema'
import { useLightDraft } from './store'

type Hit = Pick<ModelSurfaceHit, 'targetId' | 'point'> & { normal?: Vec3 }
type Edge = { id: string; edge: number; normal: Vec3; points: Vec3[] }
export function acceptsMount(kind: Mount, fixture: LightSettings['fixture']) {
  if (fixture === 'stake') return kind === 'path'
  if (kind === 'path' || (isFoliage(kind) && fixture !== 'strand')) return false
  if (kind === 'column' && (fixture === 'icicle' || fixture === 'curtain')) return false
  return true
}

export function exposedEdges(groups: ReturnType<typeof roofIslands>): Edge[] {
  return groups.flatMap(({ runs }) =>
    runs.map((_, edge) => {
      const path = eaveRun(runs, edge, 0)
      const { id, normal } = path[0]!
      return { id, normal, edge, points: path.map((p) => p.point) }
    }),
  )
}

// The same physical edge data drives both point snapping and explicit outline selection.
export function createEaveQuery() {
  const roofs = new Map<string, Edge[]>()
  let snapshot = useScene.getState().nodes
  return (id: string, position: Vector3, plan = false) => {
    const { nodes } = useScene.getState()
    if (snapshot !== nodes) {
      roofs.clear()
      snapshot = nodes
    }
    const host = nodes[id as AnyNodeId]
    const roof = host?.type === 'roof' ? host.id : host?.parentId
    if (!roof || nodes[roof as AnyNodeId]?.type !== 'roof') return []
    let edges = roofs.get(roof)
    if (!edges) {
      edges = exposedEdges(roofIslands(nodes, id))
      roofs.set(roof, edges)
    }
    return nearestSurfaceEdges(edges, position, plan, 0.12)
  }
}

// Native selection already resolved the object. Use only its contact to
// choose the facing side and the nearest exposed edge.
export function selectedMount(hit: Hit, towardEye?: Vector3) {
  const { nodes } = useScene.getState()
  const { settings } = useLightDraft.getState()
  const host = nodes[hit.targetId as AnyNodeId],
    kind = mountKind(host)
  if (!host || !kind || !acceptsMount(kind, settings.fixture)) return
  const level = nodes[resolveLevelId(host, nodes) as AnyNodeId]
  if (level?.type !== 'level') return
  const parent = sceneRegistry.nodes.get(level.id)
  if (!parent) return
  parent.updateWorldMatrix(true, false)
  const matrix = parent.matrixWorld.clone()
  const make = (edge?: Edge, contact?: number) => {
    const id = (edge?.id ?? host.id) as AnyNodeId
    let normal = edge
      ? new Vector3(...edge.normal).transformDirection(matrix).toArray()
      : hit.normal
    let side: number | undefined
    let railSeat: RailSeat | undefined
    if (towardEye && (host.type === 'window' || host.type === 'door')) {
      const frame = sceneRegistry.nodes.get(host.id)
      if (frame) {
        frame.updateWorldMatrix(true, false)
        const z = new Vector3(0, 0, 1).transformDirection(frame.matrixWorld)
        const dot = hit.normal ? z.dot(new Vector3(...hit.normal)) : 0
        const facing = Math.abs(dot) > 0.7 ? dot : z.dot(towardEye)
        if (Math.abs(facing) < 0.015) return
        side = Math.sign(facing)
      }
    }
    if (host.type === 'fence') {
      const local = new Vector3(...hit.point).applyMatrix4(matrix.clone().invert())
      const attachment = capturePointAttachment(host, local.toArray(), nodes)?.parameters
      const f = getFenceCenterlineFrameAt(host, Number(attachment?.t ?? 0.5))
      const out = new Vector3(f.normal.x, 0, f.normal.y).transformDirection(matrix)
      const face = hit.normal ? out.dot(new Vector3(...hit.normal)) : 0
      const offset = Number(attachment?.side ?? 0)
      if (
        towardEye &&
        hit.normal &&
        Math.abs(local.y - fenceTop(nodes, host)) < 0.003 &&
        new Vector3(0, 1, 0).transformDirection(matrix).dot(new Vector3(...hit.normal)) > 0.85
      ) {
        railSeat = { cross: 0, inset: 0 }
      }
      side =
        Math.sign(
          Math.abs(face) > 0.65
            ? face
            : Math.abs(offset) > 0.005
              ? offset
              : towardEye
                ? out.dot(towardEye)
                : 1,
        ) || 1
    }
    if (towardEye && host.type === 'wall') {
      const { normal: n } = getWallChordFrame(host)
      const outward = new Vector3(n.x, 0, n.y).transformDirection(matrix)
      const face = hit.normal ? outward.dot(new Vector3(...hit.normal)) : 0
      const dot = Math.abs(face) > 0.7 ? face : outward.dot(towardEye)
      if (Math.abs(dot) <= 0.015) return
      normal = outward.multiplyScalar(Math.sign(dot)).toArray()
    }
    const boundary =
      edge || kind === 'wall'
        ? {
            ...initialBoundary(kind, surfaceOffset(settings, new Vector3(0, 0, 1))),
            range: 'edge' as const,
            edge: edge?.edge ?? 0,
            contact,
          }
        : undefined
    const proposal = prepareHost(
      id,
      'outline',
      normal,
      undefined,
      boundary,
      side,
      level.id,
      hit.point,
      railSeat,
    )
    if (edge && proposal.settings.boundary?.edge !== edge.edge)
      throw new Error('这一边被挡住了，请选外露的边。')
    return proposal
  }
  if (kind !== 'eave') return make()
  const local = new Vector3(...hit.point).applyMatrix4(matrix.clone().invert())
  const closest = createEaveQuery()(host.id, local, !towardEye)[0]
  if (!closest) return
  const { edge, nearest } = closest
  const a = edge.points[0]!,
    b = edge.points.at(-1)!
  const dx = b[0] - a[0],
    dz = b[2] - a[2]
  const t = ((nearest.x - a[0]) * dx + (nearest.z - a[2]) * dz) / Math.max(1e-10, dx * dx + dz * dz)
  return make(edge, Math.min(1, Math.max(0, t)))
}

export function worldCable(path: LightSettings, matrix: Matrix4) {
  const spans: number[] = []
  const cable = buildCable(path, spans)
  return cableRuns(path, cable, spans).map((run) =>
    run.map((p) => new Vector3(...p).applyMatrix4(matrix).toArray()),
  )
}

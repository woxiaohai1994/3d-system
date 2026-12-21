import { type AnyNodeId, sceneRegistry, useScene, sampleFenceCenterline } from '@pascal-app/core'
import { type ModelSurfaceHit, pickViewFocus } from '@pascal-app/viewer'
import {
  type BufferGeometry,
  type Camera,
  EdgesGeometry,
  Line3,
  type Mesh,
  type Ray,
  type Vector2,
  Vector3,
} from 'three'
import { fenceTop } from './fence-guide'
import { frameGuide } from './frame-guide'
import { buildCable } from './layout'
import { createEaveQuery } from './mount-picker'
import type { LightSettings, Vec3 } from './schema'

export type Contour = { hit: ModelSurfaceHit; line: Vec3[]; frameSeat?: LightSettings['frameSeat'] }
const edges = new WeakMap<BufferGeometry, Float32Array>()
// For a fused mesh consider only sharp edges in the plane that was hit.
// Stop at a fork rather than guessing a different window or a hidden edge.
export function faceEdges(hit: ModelSurfaceHit) {
  const mesh = hit.object as Mesh
  if (!mesh.isMesh || hit.instanceId != null || !mesh.geometry?.attributes.position) return []
  const g = mesh.geometry
  let list = edges.get(g)
  if (!list) {
    if (g.attributes.position!.count > 160000) return []
    const outline = new EdgesGeometry(g, 32)
    list = Float32Array.from(outline.getAttribute('position').array)
    outline.dispose()
    edges.set(g, list)
  }
  const point = new Vector3(...hit.point),
    normal = new Vector3(...hit.normal)
  const inPlane = (p: Vector3) => Math.abs(p.dot(normal) - point.dot(normal)) < 0.003
  const segments: Line3[] = []
  let start: Line3 | undefined,
    best = 0.22
  for (let i = 0; i < list.length; i += 6) {
    const a = new Vector3().fromArray(list, i).applyMatrix4(mesh.matrixWorld)
    if (!inPlane(a)) continue
    const b = new Vector3().fromArray(list, i + 3).applyMatrix4(mesh.matrixWorld)
    if (!inPlane(b)) continue
    const segment = new Line3(a, b)
    const d = segment.closestPointToPoint(point, true, new Vector3()).distanceTo(point)
    if (d < best) {
      best = d
      start = segment
    }
    segments.push(segment)
  }
  if (!start) return []
  const line = [start.start, start.end]
  const used = new Set([start])
  function extend() {
    while (line.length < 256) {
      const last = line.at(-1)!
      const next = segments.filter(
        (s) =>
          !used.has(s) && (s.start.distanceTo(last) < 0.0005 || s.end.distanceTo(last) < 0.0005),
      )
      if (next.length !== 1) break
      const s = next[0]!
      used.add(s)
      line.push(s.start.distanceTo(last) < 0.0005 ? s.end : s.start)
      if (line.at(-1)!.distanceTo(line[0]!) < 0.0005) break
    }
  }
  extend()
  if (line.at(-1)!.distanceTo(line[0]!) > 0.0005) {
    line.reverse()
    extend()
  }
  return line.map((v) => v.toArray())
}
export function createContourQuery() {
  const eaves = createEaveQuery()
  return (
    hit: ModelSurfaceHit,
    levelId: string,
    settings: LightSettings,
    manual: boolean,
  ): Contour | undefined => {
    const level = sceneRegistry.nodes.get(levelId)
    const nodes = useScene.getState().nodes
    const host = nodes[hit.targetId as AnyNodeId]
    if (!host || !level) return
    const world = (p: Vec3) => level.localToWorld(new Vector3(...p)).toArray()
    const origin = new Vector3(...hit.point)
    if (host.type === 'roof' || host.type === 'roof-segment') {
      const near = eaves(host.id, level.worldToLocal(origin))[0]
      if (!near || near.distance > 0.22) return
      return {
        line: near.edge.points.map(world),
        hit: {
          ...hit,
          targetId: near.edge.id,
          normal: new Vector3(...near.edge.normal).transformDirection(level.matrixWorld).toArray(),
        },
      }
    }
    if (host.type === 'window' || host.type === 'door') {
      const obj = sceneRegistry.nodes.get(host.id)
      if (!obj) return
      const side = Math.sign(obj.worldToLocal(origin).z) || 1
      const { path } = frameGuide(
        nodes,
        host,
        'outline',
        0,
        false,
        side,
        undefined,
        settings.cableRadius,
      )
      // Recognition needs the physical trim, before clipping a proposed cable
      // against neighbouring solids. The frame itself is its support.
      const line = buildCable({ ...settings, ...path, mode: 'path', skippedSpans: undefined }).map(
        world,
      )
      if (line.length > 1)
        return {
          line,
          frameSeat: path.frameSeat,
          hit: {
            ...hit,
            normal: new Vector3(0, 0, side).transformDirection(obj.matrixWorld).toArray(),
          },
        }
    }
    if (host.type === 'fence') {
      const y = fenceTop(nodes, host) + settings.cableRadius
      return {
        line: sampleFenceCenterline(host, host.path?.length || host.curveOffset ? 48 : 1).map((p) =>
          world([p.x, y, p.y]),
        ),
        hit: {
          ...hit,
          normal: new Vector3(0, 1, 0).transformDirection(level.matrixWorld).toArray(),
        },
      }
    }
    if (manual && host.type === 'item') {
      const line = faceEdges(hit)
      if (line.length >= 2) return { line, hit }
    }
  }
}

export function snapContour(
  c: Contour,
  camera: Camera,
  ray: Ray,
  mouse: Vector2,
  size: { width: number; height: number },
  locked: boolean,
) {
  const p = pickViewFocus(camera, ray, mouse, size, [c.line], locked ? 26 : 15)
  const obj = sceneRegistry.nodes.get(c.hit.targetId)
  if (!p || !obj || (!locked && p.distanceTo(new Vector3(...c.hit.point)) > 0.22)) return null
  return {
    ...c.hit,
    point: p.toArray(),
    localPoint: obj.worldToLocal(p.clone()).toArray(),
    distance: p.distanceTo(ray.origin),
  }
}

// Include vertices crossed on the shortest connected arc. The preview and the
// saved cable use this same path, including the seam of closed frames.
export function bends(line: Vec3[], from: Vector3, to: Vector3) {
  const vertices = line.map((p) => new Vector3(...p))
  const lengths = [0]
  const segments = vertices.slice(1).map((v, i) => {
    const segment = new Line3(vertices[i]!, v)
    lengths.push(lengths[i]! + segment.distance())
    return segment
  })
  const along = (p: Vector3) => {
    let best = Infinity,
      at = 0
    segments.forEach((s, i) => {
      const v = s.closestPointToPoint(p, true, new Vector3())
      const d = v.distanceToSquared(p)
      if (d < best) {
        best = d
        at = lengths[i]! + s.start.distanceTo(v)
      }
    })
    return at
  }
  const start = along(from),
    end = along(to),
    total = lengths.at(-1)!
  if (!total) return []
  const loop = vertices[0]!.distanceTo(vertices.at(-1)!) < 0.0005
  let delta = end - start
  if (loop && Math.abs(delta) > total / 2) delta -= Math.sign(delta) * total
  const dir = Math.sign(delta)
  return vertices
    .slice(0, -1)
    .map((p, i) => {
      const distance = dir * (lengths[i]! - start)
      return { p, d: loop && distance < 0 ? distance + total : distance }
    })
    .filter((x) => x.d > 0.005 && x.d < Math.abs(delta) - 0.005)
    .sort((a, b) => a.d - b.d)
    .map((x) => x.p)
}

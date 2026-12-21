import {
  type AnyNode,
  calculateLevelMiters,
  getWallChordFrame,
  getWallCurveFrameAt,
  getWallCurveParameter,
  getWallPlanFootprint,
  getWallThickness,
  isCurvedWall,
  overlapsPlacementCutout,
  segmentIntersectsVolume,
  type WallNode,
} from '@pascal-app/core'
import { nodeLevelFrame } from '@pascal-app/core/procedural-items'
import { getRoofSegmentWallFace, type RoofSegmentNode } from '@pascal-app/core/schema'
import { mountedParts, modelledWallVolumes, roofSurfaceMatrix } from '@pascal-app/viewer'
import { Euler, Line3, Matrix4, Vector3 } from 'three'
import { c9Lens } from './lamps/c9'
import { roofFaces, roofProbe } from './roof-perimeter'
import type { LightSettings, Vec3 } from './schema'

// All coordinates below are in the strand's local frame. Drawing and both
// directions of placement checking consume these exact same pieces.
export type ClipPiece = { a: Vector3; b: Vector3; radius: number; metal: boolean }
export type ClipMount = {
  issue?: 'travel' | 'unsupported'
  away: Vec3
  parts: ClipPiece[]
  support: 'edge' | 'plate' | 'wire' | 'opening' | 'flush'
}
const up = new Vector3(0, 1, 0)
const offset = (p: Vector3, n: Vector3, d: number) => p.clone().addScaledVector(n, d)
const within = (v: number, min: number, max: number, inset: number) =>
  max - min > inset * 2 ? Math.max(min + inset, Math.min(v, max - inset)) : (min + max) / 2

type Scene = Readonly<Record<string, AnyNode>>
type Fit = (
  mount: Vector3,
  away: Vector3,
  parts: ClipPiece[],
  tangent: Vector3,
) => ClipMount['support']

function bar(parts: ClipPiece[], a: Vector3, b: Vector3, radius: number, metal = false) {
  if (a.distanceToSquared(b) > 1e-10) parts.push({ a, b, radius, metal })
}

function arm(parts: ClipPiece[], from: Vector3, mount: Vector3, normal: Vector3) {
  const delta = mount.clone().sub(from)
  const projection = delta.dot(normal)
  if (projection > 0.05 && delta.lengthSq() - projection ** 2 > 0.0001) {
    const bend = offset(mount, normal, -0.04)
    bar(parts, from, bend, 0.006)
    bar(parts, bend, mount, 0.006)
  } else bar(parts, from, mount, 0.006)
}

function backPlate(
  parts: ClipPiece[],
  contact: Vector3,
  normal: Vector3,
  top: Vector3,
  mount: Vector3,
  away: Vector3,
  elbow = false,
) {
  // Keep the same 1 mm skin as the editor's native placement margin.
  const foot = offset(contact, normal, 0.0133)
  const side = new Vector3().crossVectors(top, normal).normalize()
  const along = new Vector3().crossVectors(normal, side)
  for (const sign of [-1, 1]) {
    const edge = offset(foot, along, sign * 0.021)
    bar(parts, foot, edge, 0.011)
    bar(parts, offset(edge, along, -sign * 0.006), offset(edge, along, -sign * 0.001), 0.012, true)
  }
  if (elbow) {
    // Come clear of the trim before turning parallel to the wall.
    const reach = mount.clone().sub(foot).dot(away)
    const bend = offset(foot, away, reach - 0.025)
    const neck = offset(mount, away, -0.025)
    bar(parts, foot, bend, 0.006)
    bar(parts, bend, neck, 0.006)
    bar(parts, neck, mount, 0.006)
  } else arm(parts, foot, mount, away)
  return 'plate' as const
}

function roofFit(host: RoofSegmentNode, nodes: Scene, local: Matrix4, n: LightSettings): Fit {
  const plate = n.clipMount === 'plate'
  const matrix = roofSurfaceMatrix(nodeLevelFrame(host.id, nodes)).premultiply(local)
  const inverse = matrix.clone().invert()
  const faces = roofFaces(host)
  // A cut through the wall volume has no exposed underside. Its vertical
  // closure can live on the merged roof even when absent on the child mesh.
  const wallX = getRoofSegmentWallFace(host, 'front').length / 2
  const wallZ = getRoofSegmentWallFace(host, 'right').length / 2
  const parent = host.parentId ? nodes[host.parentId] : undefined
  const hasWall =
    host.wallShell === 'include' ||
    (host.wallShell !== 'omit' &&
      !(host.roofType === 'shed' && parent?.type === 'roof' && parent.children.length > 1))
  const { cast, clear } = roofProbe(host)
  const top = up.clone().transformDirection(matrix)
  return (mount, away, parts, tangent) => {
    const edge = mount.clone().applyMatrix4(inverse)
    // Saved face normals are in the original level frame. A rotated roof
    // keeps the same attached edge, determined by the current run in local space.
    const run = tangent.clone().transformDirection(inverse)
    if (Math.hypot(run.x, run.z) < 1e-6) return 'wire'
    const flat = new Vector3(run.x, 0, run.z).normalize()
    let best = Infinity
    let out = new Vector3()
    let base = new Vector3()
    for (const { a, b, normal } of faces) {
      const outward = new Vector3(normal[0], 0, normal[1])
      const line = new Line3(new Vector3(a[0], edge.y, a[1]), new Vector3(b[0], edge.y, b[1]))
      const len = line.distance()
      const p = line.at(
        within(line.closestPointToPointParameter(edge, true), 0, 1, 0.09 / len),
        new Vector3(),
      )
      const score = p.distanceTo(edge) + Math.abs(outward.dot(flat)) * 4
      if (score >= best) continue
      best = score
      out = outward
      base = p
    }
    edge.copy(base)
    away.copy(out).transformDirection(matrix)
    if (host.roofType === 'gable' && Math.abs(edge.z) < 0.035 && Math.abs(out.x) > 0.999)
      edge.z = edge.z < 0 ? -0.035 : 0.035
    const attach = (edge: Vector3, parts: ClipPiece[], depth: number): ClipMount['support'] => {
      const jaw = offset(edge, out, -depth)
      if (
        !plate &&
        hasWall &&
        Math.abs(out.x * out.z) > 0.00001 &&
        Math.abs(jaw.x) < wallX + 0.01 &&
        Math.abs(jaw.z) < wallZ + 0.01
      )
        return 'wire'
      const low = cast(offset(jaw, up, -0.5), up, 1.5)
      const high = cast(offset(jaw, up, 1), up.clone().negate(), 1.5)
      if (
        !low ||
        !high ||
        high.point[1] - low.point[1] < 0.003 ||
        high.point[1] - low.point[1] > host.deckThickness * 3 + host.shingleThickness * 3 + 0.03
      )
        return 'wire'
      if (plate) {
        const start = offset(edge, out, 0.15)
        // On a rising shed roof the inner sample lies below the fascia.
        // Project the soffit out to the lip before locating the plate.
        const below = new Vector3(...low.normal)
        const rise = Math.abs(below.y) > 0.1 ? Math.max(0, -below.dot(out) / below.y) * depth : 0
        start.y = low.point[1] + rise + (high.point[1] - low.point[1]) * 0.26
        const face = cast(start, out.clone().negate(), 0.26)
        if (!face) return 'wire'
        return backPlate(
          parts,
          new Vector3(...face.point).applyMatrix4(matrix),
          new Vector3(...face.normal).transformDirection(matrix),
          top,
          mount,
          away,
        )
      }
      if (Math.abs(low.normal[1]) < 0.1 || Math.abs(high.normal[1]) < 0.1) return 'wire'
      const ends: Vector3[] = []
      for (const hit of [low, high]) {
        const normal = new Vector3(...hit.normal)
        const tip = offset(new Vector3(...hit.point), normal, 0.0095)
        const slope = -normal.dot(out) / normal.y
        const spine = offset(tip, out, 0.092)
        spine.y += slope * 0.092
        const pad = tip.clone().lerp(spine, 0.16)
        ends.push(spine.applyMatrix4(matrix))
        tip.applyMatrix4(matrix)
        bar(parts, tip, pad.applyMatrix4(matrix), 0.008)
        bar(parts, tip, spine, 0.005, true)
      }
      const [lower, upper] = ends as [Vector3, Vector3]
      bar(parts, lower, upper, 0.006, true)
      bar(parts, lower, lower.clone().lerp(upper, 0.09), 0.009)
      arm(parts, lower, mount, away)
      return 'edge'
    }
    if (Math.abs(out.x * out.z) < 0.00001) return attach(edge, parts, 0.058)
    // A diagonal trim can cross a wall. Try a shallower bite, then slide
    // the contact along the same lip without moving the socket or the wire.
    const axis = clipDirection(away, (n.clipAngle * Math.PI) / 180)
    let blocked: ClipPiece[] | undefined
    for (const delta of [0, 0.035, -0.035, 0.075, -0.075, 0.115, -0.115]) {
      const contact = edge.clone().addScaledVector(flat, delta)
      for (const depth of [0.058, 0.035, 0.022]) {
        const candidate: ClipPiece[] = []
        const support = attach(contact, candidate, depth)
        if (support === 'wire' || !candidate.every((p) => clear(p.a, p.b, p.radius, inverse)))
          continue
        if (touchesBracket(candidate, mount, axis)) {
          blocked ??= candidate
          continue
        }
        parts.push(...candidate)
        return support
      }
    }
    if (blocked) {
      parts.push(...blocked)
      return plate ? 'plate' : 'edge'
    }
    return plate ? 'wire' : 'flush'
  }
}

function fitter(host: AnyNode, nodes: Scene, local: Matrix4, n: LightSettings): Fit | undefined {
  if (
    host.type === 'roof-segment' &&
    (n.quickMount === 'eave' || (!n.quickMount && n.clipMount)) &&
    host.parentId &&
    nodes[host.parentId]
  )
    return roofFit(host, nodes, local, n)
  if ((host.type === 'window' || host.type === 'door') && host.parentId) {
    // The fixed frame itself supports the clip. The surrounding wall has a
    // cutout here and must not discard every lamp as an unsupported plate.
    if (n.frameSeat && n.quickMount === host.type) return () => 'edge'
    const wall = nodes[host.parentId]
    if (wall?.type === 'wall') return fitter(wall, nodes, local, n)
  }
  if (host.type !== 'wall') return
  const frame = getWallChordFrame(host)
  // A rendered wall is faceted. A plate on the analytical arc can be
  // several millimetres inside a chord, especially on an inside bend.
  const perimeter = isCurvedWall(host)
    ? getWallPlanFootprint(
        host,
        calculateLevelMiters(
          Object.values(nodes).filter(
            (w): w is WallNode => w.type === 'wall' && w.parentId === host.parentId,
          ),
        ),
      )
    : undefined
  const level = local.clone().invert()
  const top = up.clone().transformDirection(local)
  const face = !perimeter && host.children.length ? modelledWallVolumes(host, nodes)[0] : undefined
  const trim =
    !perimeter && n.quickMount === 'wall' && n.boundary?.exterior
      ? mountedParts(host.parentId, nodes)
      : []
  const clearPlate = (parts: ClipPiece[]) =>
    parts.every((part) => {
      const from = part.a.clone().applyMatrix4(level).toArray()
      const to = part.b.clone().applyMatrix4(level).toArray()
      return !trim.some((box) =>
        segmentIntersectsVolume({ from, to, radius: part.radius + 0.001 }, box),
      )
    })
  return (mount, away, parts) => {
    const p = mount.clone().applyMatrix4(level)
    const s = (p.x - frame.start.x) * frame.tangent.x + (p.z - frame.start.y) * frame.tangent.y
    if (frame.length < 0.02 || s < -0.3 || s > frame.length + 0.3) return 'wire'
    const t = within(getWallCurveParameter(host, p.x, p.z), 0, 1, 0.03 / frame.length)
    // The plate extends 21 mm above/below the centre, with an 11 mm end cap.
    if (
      face?.cutouts &&
      overlapsPlacementCutout(face, (t - 0.5) * frame.length, p.y - face.position[1], 0.032)
    )
      return 'opening'
    const { point, normal } = getWallCurveFrameAt(host, t)
    const outward = new Vector3(normal.x, 0, normal.y).transformDirection(local)
    const back = (p.x - point.x) * normal.x + (p.z - point.y) * normal.y < 0
    if (back) outward.negate()
    const contact = new Vector3(point.x, p.y, point.y)
      .applyMatrix4(local)
      .addScaledVector(outward, getWallThickness(host) / 2)
    if (perimeter?.length) {
      const count = perimeter.length / 2 - 1
      const i = Math.floor(t * count)
      const index = back ? i : perimeter.length - 1 - i
      const a = perimeter[index]!,
        b = perimeter[index + (back ? 1 : -1)]!
      const line = new Line3(new Vector3(a.x, p.y, a.y), new Vector3(b.x, p.y, b.y))
      line.closestPointToPoint(p, true, contact).applyMatrix4(local)
      const face = new Vector3(a.y - b.y, 0, b.x - a.x).transformDirection(local)
      if (face.dot(outward) < 0) face.negate()
      if (face.lengthSq() > 0) outward.copy(face)
    }
    away.copy(outward)
    if (!n.boundary && contact.distanceTo(mount) > 0.45) return 'wire'
    const support = backPlate(parts, contact, outward, top, mount, away)
    if (!trim.length || clearPlate(parts)) return support
    // Keep the lamp at its station. Slide only the wall fixing, within the
    // same face and outside door and window openings.
    const along = new Vector3(frame.tangent.x, 0, frame.tangent.y).transformDirection(local)
    for (let step = 1; step <= 6; step++)
      for (const sign of [-1, 1]) {
        const shift = sign * step * 0.035
        const station = t * frame.length + shift
        if (station < 0.03 || station > frame.length - 0.03) continue
        if (
          face?.cutouts &&
          overlapsPlacementCutout(face, station - 0.5 * frame.length, p.y - face.position[1], 0.032)
        )
          continue
        const next = offset(contact, along, shift)
        const trial: ClipPiece[] = []
        backPlate(trial, next, outward, top, mount, away, true)
        if (!clearPlate(trial)) continue
        parts.splice(0, parts.length, ...trial)
        return support
      }
    return support
  }
}

// The pivot and socket meet by design. Check the swept head only against
// the fixed support, using the same shoulder, belly and tip as the lathe.
function touchesBracket(parts: ClipPiece[], mount: Vector3, axis: Vector3) {
  const line = new Line3(),
    nearest = new Vector3()
  for (const [width, height] of c9Lens) {
    const center = offset(mount, axis, 0.012 + height * 0.001)
    for (const { a, b, radius } of parts) {
      line.set(a, b).closestPointToPoint(center, true, nearest)
      if (nearest.distanceToSquared(center) < (width * 0.001 + radius) ** 2) return true
    }
  }
  return false
}

export function clipDirection(away: Vector3, angle: number) {
  return new Vector3(0, Math.cos(angle), 0).addScaledVector(away, Math.sin(angle)).normalize()
}

export function clipFittings(n: LightSettings, nodes: Scene) {
  const local = new Matrix4()
    .makeRotationFromEuler(new Euler(...n.rotation))
    .setPosition(...n.position)
    .invert()
  const faces = new Map(n.anchors.map((a) => [a.index, a.nodeId]))
  const mounts = new Map<string, Fit | undefined>()
  return (span: number, origin: Vec3, away: Vector3, angle: number, tangent: Vector3) => {
    const mount = new Vector3(...origin)
    const parts: ClipPiece[] = []
    const id = faces.get(span)
    const host = id && nodes[id]
    let support: ClipMount['support'] = 'wire'
    if (
      id &&
      host &&
      ((n.quickMount && n.boundary) || faces.get((span + 1) % n.points.length) === id)
    ) {
      if (!mounts.has(id)) mounts.set(id, fitter(host, nodes, local, n))
      support = mounts.get(id)?.(mount, away, parts, tangent) ?? 'wire'
    }
    const base = (n.clipAngle * Math.PI) / 180
    const axis = clipDirection(away, base)
    let issue: ClipMount['issue']
    if (
      support === 'wire' &&
      Math.hypot(tangent.x, tangent.z) > 1e-6 &&
      n.boundary &&
      (n.quickMount === 'eave' || n.quickMount === 'wall')
    )
      issue = 'unsupported'
    else if (touchesBracket(parts, mount, axis)) issue = 'travel'
    // An invalid interval is never hidden by randomness. Back off only
    // the affected station's deviation, keeping its seed and nominal angle.
    if (!issue && angle !== base) {
      for (const weight of [1, 0.5, 0.25]) {
        const candidate = clipDirection(away, base + (angle - base) * weight)
        if (!touchesBracket(parts, mount, candidate)) {
          axis.copy(candidate)
          break
        }
      }
    }
    const pivot = new Vector3().crossVectors(up, away)
    const pin = (d: number, r: number, metal = false) =>
      bar(parts, offset(mount, pivot, -d), offset(mount, pivot, d), r, metal)
    pin(0.012, 0.009)
    pin(0.014, 0.004, true)
    bar(parts, mount, offset(mount, axis, 0.012), 0.0075)
    return { axis, clip: { away: away.toArray(), parts, support, issue } satisfies ClipMount }
  }
}

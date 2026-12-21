import {
  type AnyNode,
  collectRoofSurfaces,
  type PlacementVolume,
  type RoofSurfaceEntry,
} from '@pascal-app/core'
import { nodeLevelFrame, transformPoint } from '@pascal-app/core/procedural-items'
import { createPlacementClearance } from '@pascal-app/editor/surfaces'
import { createRoofSurfaceProximityQuery } from '@pascal-app/viewer'
import { Euler, Line3, Matrix4, Sphere } from 'three'
import { resolveLightAnchor } from './attachment'
import { layoutBounds } from './bulb-shape'
import { createLampEnvelope } from './lamp-envelope'
import type { Lamp } from './layout'
import { isStringLight, type LightSettings, type StringLightNode, type Vec3 } from './schema'

// Converting a curtain to a manual Bézier releases the perimeter but its
// drops still hang above the same physical roofs.
export function eaveRoof(n: LightSettings, nodes: Readonly<Record<string, AnyNode>>) {
  const id =
    n.quickMount === 'eave'
      ? n.surfaceTargets?.[0]
      : !n.quickMount && (n.fixture === 'curtain' || n.fixture === 'icicle')
        ? n.anchors.find((a) => nodes[a.nodeId]?.type === 'roof-segment')?.nodeId
        : undefined
  const parent = id && nodes[id]?.parentId
  const roof = parent && nodes[parent]
  return roof && roof.type === 'roof' ? roof : undefined
}

export function eaveClearance(n: LightSettings, nodes: Readonly<Record<string, AnyNode>>) {
  const roof = eaveRoof(n, nodes)
  if (!roof) return
  const entries = collectRoofSurfaces(roof, nodes)
  if (entries.length < 2 && n.quickMount === 'eave') return
  const probe = createRoofSurfaceProximityQuery(entries, nodes)
  const world = new Matrix4()
    .makeRotationFromEuler(new Euler(...n.rotation))
    .setPosition(...n.position)
  const bounds = layoutBounds(n)
  const sphere = bounds.getBoundingSphere(new Sphere())
  const radius = Math.max(sphere.radius + sphere.center.length(), n.cableRadius) + 0.003
  const line = new Line3()
  const owner = (span: number) =>
    n.quickMount === 'eave' ? (n.anchors[span]?.nodeId ?? n.surfaceTargets[0]!) : ''
  let support = ''
  const { check, result } = createPlacementClearance((s, r) => probe(s, r, support))
  const envelope = createLampEnvelope(n, world, bounds, check)
  return {
    // A clip may point into a reentrant corner. Keep both heads clear of
    // the other run even when a single side is resampled from its own start.
    seam: n.fixture === 'clip' ? radius + (n.asset ? 0 : 0.012) + sphere.radius : radius,
    blocked(span: number, lamp: Lamp) {
      support = owner(span)
      const hits = result.collisions
      envelope.lamp(lamp)
      return result.collisions > hits
    },
    height(span: number, mount: Vec3, length: number) {
      line.start.fromArray(mount).applyMatrix4(world)
      const host = owner(span)
      const hit = (h: number) => {
        line.end.copy(line.start)
        line.end.y -= h
        return probe(line, radius, host)
      }
      if (!hit(length)) return length
      // A ray can miss a sloping lip that grazes the bulb. The swept envelope
      // only grows as a column gets longer, so find its first contact.
      let lo = 0,
        hi = length
      while (hi - lo > 0.001) {
        const mid = (lo + hi) / 2
        if (hit(mid)) hi = mid
        else lo = mid
      }
      return lo
    },
  }
}

// Read the saved supports, never the neighbour's filtered layout. Otherwise
// two facing installations could repeatedly hide and reveal each other.
export function otherEaveLights(
  nodes: Readonly<Record<string, AnyNode>>,
  entries: RoofSurfaceEntry[],
  excluded: ReadonlySet<string>,
) {
  const levels = new Set(entries.map((e) => e.roof.parentId))
  const others = new Map<string, number>()
  for (const { segment, elevationOffset } of entries)
    if (!excluded.has(segment.id)) others.set(segment.id, elevationOffset)
  const result: { light: StringLightNode; offset: number }[] = []
  if (!others.size) return result
  for (const levelId of levels) {
    const level = levelId && nodes[levelId]
    if (!level || level.type !== 'level') continue
    for (const key of level.children) {
      const light: unknown = nodes[key]
      if (
        !isStringLight(light) ||
        light.quickMount !== 'eave' ||
        light.visible === false ||
        !light.surfaceTargets?.length ||
        !light.anchors?.length ||
        light.metadata?.lightDraft ||
        light.curve !== 'straight' ||
        light.spanKinds?.length
      )
        continue
      const offset = others.get(light.surfaceTargets[0]!)
      if (offset !== undefined) result.push({ light, offset })
    }
  }
  return result
}

export function facingEaves(
  nodes: Readonly<Record<string, AnyNode>>,
  entries: RoofSurfaceEntry[],
  distance: number,
  connected: Set<string>,
) {
  const reservations: PlacementVolume[] = []
  for (const { light, offset } of otherEaveLights(nodes, entries, connected)) {
    const head = layoutBounds(light).getBoundingSphere(new Sphere())
    const reach = head.radius + head.center.length() + (light.fixture === 'clip' ? 0.012 : 0)
    // With two offset cables the mounting arms can cross while the wires
    // themselves remain apart. Keep both arms or both heads clear.
    const depth = Math.max(distance + (light.boundary?.distance ?? 0), 2 * reach)
    const points = light.anchors.map((anchor) => {
      const { nodeId, point } = resolveLightAnchor(anchor, nodes)
      if (!nodes[nodeId]) return undefined
      const p = transformPoint(nodeLevelFrame(nodeId, nodes), point)
      p[1] += offset
      return p
    })
    for (let i = 0; i < points.length - (light.closed ? 0 : 1); i++) {
      const a = points[i],
        b = points[(i + 1) % points.length]
      if (!a || !b || light.skippedSpans?.includes(i)) continue
      const dx = b[0] - a[0],
        dz = b[2] - a[2]
      reservations.push({
        position: [(a[0] + b[0]) / 2, Math.min(a[1], b[1]) - reach, (a[2] + b[2]) / 2],
        dimensions: [Math.hypot(dx, dz) + 2 * reach, Math.abs(a[1] - b[1]) + 2 * reach, 2 * depth],
        rotation: [0, -Math.atan2(dz, dx), 0],
      })
    }
  }
  return reservations
}

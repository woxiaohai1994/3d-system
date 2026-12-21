import {
  type AnyNode,
  calculateLevelMiters,
  convexHull2D,
  getFloorPlacedFootprints,
  getWallPlanFootprint,
  nodeRegistry,
  type PlacementVolume,
  useInteractive,
  type WallNode,
  wallPlacementVolumes,
} from '@pascal-app/core'
import { nodeLevelFrame } from '@pascal-app/core/procedural-items'
import { Group, Matrix4, type Mesh, Vector3 } from 'three'
import { buildDoorPreviewMesh } from '../door/door-system'
import { buildWindowPreviewMesh } from '../window/window-system'
import {
  buildOpeningCutoutShape,
  getOpeningCutoutBottomPadding,
  type OpeningCutoutNode,
} from './opening-cutout-geometry'

type OpeningVolumes = {
  wall: WallNode
  base: number
  pose: unknown
  profile: [number, number][]
  parts: PlacementVolume[]
}
const cache = new WeakMap<OpeningCutoutNode, OpeningVolumes>()

// Use the same frame, glass, leaf and hardware meshes as the viewer. The
// root is a pick proxy, and the hidden cutout is an empty space, not a solid.
function openingVolumes(wall: WallNode, box: PlacementVolume, opening: OpeningCutoutNode) {
  const runtime = useInteractive.getState()
  const pose = opening.type === 'door' ? runtime.doors[opening.id] : runtime.windows[opening.id]
  const base = box.position[1]
  const last = cache.get(opening)
  if (last && last.wall === wall && last.base === base && last.pose === pose) return last
  const x = opening.position[0] - box.dimensions[0] / 2
  const bottom = opening.position[1] - opening.height / 2
  const profile = buildOpeningCutoutShape(opening, {
    left: x - opening.width / 2,
    right: x + opening.width / 2,
    bottom: bottom - getOpeningCutoutBottomPadding(opening, bottom),
    top: bottom + opening.height,
  })
    .getPoints(24)
    .map((p): [number, number] => [p.x, p.y])
  const parts: PlacementVolume[] = []
  if (opening.openingKind !== 'opening') {
    const root =
      opening.type === 'door' ? buildDoorPreviewMesh(opening) : buildWindowPreviewMesh(opening)
    const parent = new Group()
    parent.position.set(wall.start[0], base, wall.start[1])
    parent.rotation.y = box.rotation[1]
    parent.add(root)
    parent.updateMatrixWorld(true)
    const up = new Vector3(0, 1, 0)
    root.traverseVisible((obj) => {
      const mesh = obj as Mesh
      if (obj === root || !mesh.isMesh) return
      const axis = new Vector3().setFromMatrixColumn(mesh.matrixWorld, 0)
      const yaw = -Math.atan2(axis.z, axis.x)
      const local = new Matrix4().makeRotationY(-yaw).multiply(mesh.matrixWorld)
      if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox()
      const bounds = mesh.geometry.boundingBox?.clone().applyMatrix4(local)
      if (!bounds || bounds.isEmpty()) return
      const center = bounds.getCenter(new Vector3())
      // A single box across the cap blocks every drop in front of the side panes.
      // Derive the plan outline from the same visible vertices as the renderer.
      let footprint: [number, number][] | undefined
      if (
        opening.type === 'window' &&
        (opening.windowType === 'bay' || opening.windowType === 'bow') &&
        mesh.geometry.type !== 'BoxGeometry'
      ) {
        const positions = mesh.geometry.getAttribute('position')
        const point = new Vector3()
        const hull = convexHull2D(
          Array.from({ length: positions.count }, (_, i): [number, number] => {
            point.fromBufferAttribute(positions, i).applyMatrix4(local).sub(center)
            return [point.x, point.z]
          }),
        )
        if (hull.length >= 3) footprint = hull
      }
      center.applyAxisAngle(up, yaw)
      parts.push({
        sourceId: opening.id,
        footprint,
        position: [center.x, bounds.min.y, center.z],
        dimensions: bounds.getSize(new Vector3()).toArray(),
        rotation: [0, yaw, 0],
      })
    })
    root.traverse((obj) => (obj as Mesh).geometry?.dispose())
  }
  const result = { wall, base, pose, profile, parts }
  cache.set(opening, result)
  return result
}

const miters = new WeakMap<
  Readonly<Record<string, AnyNode>>,
  Map<string, ReturnType<typeof calculateLevelMiters>>
>()

// A joined wall can extend beyond both endpoints. Keep the centre of the
// opening cutouts fixed and use the actual miter polygon as the narrow test.
function joinedWallFootprint(
  wall: WallNode,
  solid: PlacementVolume,
  nodes: Readonly<Record<string, AnyNode>>,
) {
  const level = wall.parentId
  if (!level) return
  const byLevel = miters.get(nodes) ?? new Map<string, ReturnType<typeof calculateLevelMiters>>()
  if (!byLevel.has(level)) {
    byLevel.set(
      level,
      calculateLevelMiters(
        Object.values(nodes).filter(
          (n): n is WallNode =>
            n.type === 'wall' && n.parentId === level && n.visible && !n.metadata?.isGhostPreview,
        ),
      ),
    )
    miters.set(nodes, byLevel)
  }
  const c = Math.cos(solid.rotation[1]),
    s = Math.sin(solid.rotation[1])
  const poly = convexHull2D(
    getWallPlanFootprint(wall, byLevel.get(level)!).map((p) => {
      const x = p.x - solid.position[0],
        z = p.y - solid.position[2]
      return [x * c - z * s, x * s + z * c] as [number, number]
    }),
  )
  if (poly.length < 3) return
  solid.footprint = poly
  for (const [x, z] of poly) {
    solid.dimensions[0] = Math.max(solid.dimensions[0], 2 * Math.abs(x))
    solid.dimensions[2] = Math.max(solid.dimensions[2], 2 * Math.abs(z))
  }
}

/** Level-local solid wall and its movable parts. Curved walls have no native openings. */
export function modelledWallVolumes(
  wall: WallNode,
  nodes: Readonly<Record<string, AnyNode>>,
  partsOnly = false,
) {
  const volumes = wallPlacementVolumes(wall, nodes)
  const solid = volumes[0]
  if (!solid || volumes.length !== 1) return partsOnly ? [] : volumes
  if (partsOnly) volumes.length = 0
  const cutouts: [number, number][][] = []
  for (const id of wall.children) {
    const node = nodes[id]
    if (
      (node?.type !== 'door' && node?.type !== 'window') ||
      !node.visible ||
      node.metadata?.isGhostPreview
    )
      continue
    const { profile, parts } = openingVolumes(wall, solid, node)
    cutouts.push(profile)
    volumes.push(...parts)
  }
  if (!partsOnly) joinedWallFootprint(wall, solid, nodes)
  if (cutouts.length) solid.cutouts = cutouts
  return volumes
}

/** Narrow the assembly to the supporting object and its backing solid.
 * Siblings stay independent obstacles and cannot push an attachment out. */
export function supportVolumes(id: string, nodes: Readonly<Record<string, AnyNode>>) {
  const host = nodes[id]
  const parent = host?.parentId && nodes[host.parentId]
  const base = parent && parent.type === 'wall' ? parent : host
  if (base?.type !== 'wall') return []
  return modelledWallVolumes(base, nodes).filter((box) => !box.sourceId || box.sourceId === id)
}

const placedByScene = new WeakMap<
  Readonly<Record<string, AnyNode>>,
  Map<string, PlacementVolume[]>
>()

/** Surface-mounted trims are separate scene objects. Reuse the native
 * placement footprints and keep their owner IDs for selective masking. */
export function mountedParts(
  levelId: string | null | undefined,
  nodes: Readonly<Record<string, AnyNode>>,
) {
  const volumes: PlacementVolume[] = []
  const cap = nodeRegistry.get('block')?.capabilities
  const config = cap?.floorPlaced
  if (!config?.collides || !levelId) return volumes
  // Scene snapshots are immutable. Reuse the same slab query and transforms
  // for all fixtures on this level, invalidating on every geometry change.
  const levels = placedByScene.get(nodes) ?? new Map<string, PlacementVolume[]>()
  const cached = levels.get(levelId)
  if (cached) return cached
  for (const part of Object.values(nodes)) {
    if (
      part.type !== 'block' ||
      !part.visible ||
      part.metadata?.isGhostPreview ||
      part.parentId !== levelId
    )
      continue
    const lift = nodeLevelFrame(part.id, nodes).position[1] - part.position[1]
    const center = cap?.dragBounds?.(part, nodes)?.center
    for (const box of getFloorPlacedFootprints(config, part)) {
      if (!box.position) continue
      const [x, y, z] = box.position
      volumes.push({
        ...box,
        sourceId: part.id,
        position: [x, y + lift + (center ? center[1] - box.dimensions[1] / 2 : 0), z],
      })
    }
  }
  levels.set(levelId, volumes)
  placedByScene.set(nodes, levels)
  return volumes
}

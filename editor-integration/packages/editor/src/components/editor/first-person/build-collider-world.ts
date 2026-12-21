import {
  type AnyNode,
  type AnyNodeId,
  type DoorNode,
  getGarageVisibleOpeningRatio,
  getLevelElevations,
  getScaledDimensions,
  isOperationDoorType,
  nodeRegistry,
  sceneRegistry,
  subscribeSceneCommits,
  terrainFieldOf,
  useInteractive,
  useScene,
} from '@pascal-app/core'
import { computeGeometryBoundsTree } from '@pascal-app/viewer'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { acceleratedRaycast } from 'three-mesh-bvh'
import { computeSceneBoundsXZ } from '../../../lib/scene-bounds'
import { createTerrainColliderGeometry } from './terrain-collider'

const SKIPPED_MESH_NAMES = new Set(['cutout', 'collision-mesh'])
const COLLIDER_NODE_CATEGORIES = new Set(['structure', 'furnish'])
const DEDICATED_COLLIDER_NODE_TYPES = new Set<AnyNode['type']>(['elevator'])
const COLLIDER_MATERIAL = new THREE.MeshBasicMaterial()
const DOWN = new THREE.Vector3(0, -1, 0)
const UP = new THREE.Vector3(0, 1, 0)
const DOOR_LEAF_COLLIDER_DEPTH = 0.06
const OPERATION_DOOR_COLLIDER_OPEN_THRESHOLD = 0.85
const LEVEL_FALLBACK_FLOOR_THICKNESS = 0.08
const LEVEL_FALLBACK_FLOOR_PADDING = 2
const LEVEL_FALLBACK_FLOOR_MIN_SIZE = 30
const SITE_GROUND_COLLIDER_MIN_SIZE = 2000

export type FirstPersonColliderWorld = {
  meshes: THREE.Mesh[]
  bounds: THREE.Box3 | null
  dispose: () => void
}

type LevelNode = Extract<AnyNode, { type: 'level' }>
type SiteNode = Extract<AnyNode, { type: 'site' }>
type SceneNodes = ReturnType<typeof useScene.getState>['nodes']

function isMesh(object: THREE.Object3D): object is THREE.Mesh {
  return 'isMesh' in object && (object as THREE.Mesh).isMesh
}

// Renderer-effective visibility: an invisible ancestor hides the whole
// subtree at render time even when the object's own flag is true. The
// collider world must match what's rendered — the roof keeps stale,
// UNCUT per-segment CSG inside its hidden `segments-wrapper` (full-edit
// exit hides the wrapper without stripping geometry), and cloning those
// meshes would block the walkthrough player at openings the visible
// merged shell has cut through.
function isEffectivelyVisible(object: THREE.Object3D) {
  let current: THREE.Object3D | null = object
  while (current) {
    if (!current.visible) return false
    current = current.parent
  }
  return true
}

function isColliderMaterialVisible(material: THREE.Material | THREE.Material[]) {
  return Array.isArray(material) ? material.some((entry) => entry.visible) : material.visible
}

function isGenericColliderNode(node: AnyNode) {
  if (node.visible === false) return false
  if (DEDICATED_COLLIDER_NODE_TYPES.has(node.type)) return false
  const def = nodeRegistry.get(node.type)
  // Ceilings are a transparent mount surface for fixtures (lights, fans), not a
  // walkable or blocking structure — the walkthrough player must pass through
  // them rather than be held up as if standing on a floor slab.
  if (def?.surfaceRole === 'ceiling') return false
  return COLLIDER_NODE_CATEGORIES.has(def?.category ?? '')
}

function createBoxColliderGeometry(width: number, height: number, depth: number) {
  return new THREE.BoxGeometry(width, height, depth)
}

function getVisibleLevelChildren(level: LevelNode, nodes: SceneNodes) {
  return level.children
    .map((childId) => nodes[childId as AnyNodeId])
    .filter((child): child is AnyNode => Boolean(child && child.visible !== false))
}

function createLevelFallbackFloorGeometry(level: LevelNode, nodes: SceneNodes) {
  if (level.visible === false) return null

  const children = getVisibleLevelChildren(level, nodes)
  if (children.some((child) => child.type === 'slab')) return null

  const levelObject = sceneRegistry.nodes.get(level.id)
  if (!levelObject?.visible) return null

  const bounds = computeSceneBoundsXZ(children)
  const [centerX, centerZ] = bounds?.center ?? [0, 0]
  const [boundsWidth, boundsDepth] = bounds?.size ?? [0, 0]
  const width = Math.max(
    boundsWidth + LEVEL_FALLBACK_FLOOR_PADDING * 2,
    LEVEL_FALLBACK_FLOOR_MIN_SIZE,
  )
  const depth = Math.max(
    boundsDepth + LEVEL_FALLBACK_FLOOR_PADDING * 2,
    LEVEL_FALLBACK_FLOOR_MIN_SIZE,
  )

  const geometry = createBoxColliderGeometry(width, LEVEL_FALLBACK_FLOOR_THICKNESS, depth)

  levelObject.updateWorldMatrix(true, false)
  geometry.applyMatrix4(
    new THREE.Matrix4().makeTranslation(centerX, -LEVEL_FALLBACK_FLOOR_THICKNESS / 2, centerZ),
  )
  geometry.applyMatrix4(levelObject.matrixWorld)
  return geometry
}

// The visible ground is the site node's ground mesh, but `site` is a `site`
// category node and therefore excluded from the generic collider sweep. Without
// a dedicated collider, a spawn on the bare ground (no slab, or not parented to
// a level that triggers the per-level fallback) has no floor to stand on and the
// walkthrough player falls through. Derive a thin ground slab from node data (not
// the rendered mesh) so it exists regardless of geometry-mount timing. The slab
// is effectively unbounded (not sized to the site polygon): the ground plane must
// keep holding the player up even after they step past the site boundary,
// otherwise they fall below the ground plane into the void.
//
// A sculpted site takes the terrain path instead: the flat slab would hold the
// player at the datum inside an excavation and bury them inside a hill. Derived
// from the field rather than the rendered terrain mesh for the same
// mount-timing reason as the flat slab.
function createSiteGroundColliderGeometry(site: SiteNode, nodes: SceneNodes) {
  if (site.visible === false) return null

  const siteObject = sceneRegistry.nodes.get(site.id)
  if (!siteObject?.visible) return null

  const field = terrainFieldOf(site)
  if (field) {
    const terrainGeometry = createTerrainColliderGeometry(field)
    if (terrainGeometry) {
      siteObject.updateWorldMatrix(true, false)
      terrainGeometry.applyMatrix4(siteObject.matrixWorld)
      return terrainGeometry
    }
  }

  const bounds = computeSceneBoundsXZ(nodes)
  const [centerX, centerZ] = bounds?.center ?? [0, 0]
  const [boundsWidth, boundsDepth] = bounds?.size ?? [0, 0]
  const width = Math.max(
    boundsWidth + LEVEL_FALLBACK_FLOOR_PADDING * 2,
    SITE_GROUND_COLLIDER_MIN_SIZE,
  )
  const depth = Math.max(
    boundsDepth + LEVEL_FALLBACK_FLOOR_PADDING * 2,
    SITE_GROUND_COLLIDER_MIN_SIZE,
  )

  const geometry = createBoxColliderGeometry(width, LEVEL_FALLBACK_FLOOR_THICKNESS, depth)

  siteObject.updateWorldMatrix(true, false)
  geometry.applyMatrix4(
    new THREE.Matrix4().makeTranslation(centerX, -LEVEL_FALLBACK_FLOOR_THICKNESS / 2, centerZ),
  )
  geometry.applyMatrix4(siteObject.matrixWorld)
  return geometry
}

// Collision uses only world positions. Do not expand UVs, tangents, skinning or
// normals from the display model. Attribute access also decodes quantized GLBs.
function cloneWorldGeometry(mesh: THREE.Mesh) {
  const { index } = mesh.geometry
  const position = mesh.geometry.getAttribute('position')
  const count = index?.count ?? position.count
  if (count < 3) return null
  const xyz = new Float32Array(count * 3)
  const vertex = new THREE.Vector3()
  for (let i = 0; i < count; i++) {
    vertex.fromBufferAttribute(position, index ? index.getX(i) : i)
    vertex.applyMatrix4(mesh.matrixWorld).toArray(xyz, i * 3)
  }
  return new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(xyz, 3))
}

function shouldSkipColliderNode(node: AnyNode) {
  if (node.type === 'window') {
    return node.openingKind === 'opening'
  }

  if (node.type !== 'door') return false

  if (!node.segments.length) return true

  if (node.openingKind === 'opening') return true

  return node.segments.every((segment: { type: string }) => segment.type === 'empty')
}

function createDoorLeafColliderGeometry(root: THREE.Object3D, node: DoorNode) {
  const hasLeafContent = node.segments.some((segment) => segment.type !== 'empty')
  if (!hasLeafContent) return null

  const leafW = node.width - 2 * node.frameThickness
  const leafH = node.height - node.frameThickness
  if (leafW <= 0 || leafH <= 0) return null

  const leafCenterY = -node.frameThickness / 2
  const runtimeDoorState = useInteractive.getState().doors[node.id]
  const operationState = runtimeDoorState?.operationState ?? node.operationState
  const swingAngle = runtimeDoorState?.swingAngle ?? node.swingAngle

  root.updateWorldMatrix(true, false)

  if (node.doorType === 'garage-sectional' || node.doorType === 'garage-rollup') {
    const openAmount = getGarageVisibleOpeningRatio(node.doorType, operationState)
    const visibleHeight = leafH * (1 - openAmount)
    if (visibleHeight <= 0.12) return null

    const geometry = createBoxColliderGeometry(leafW, visibleHeight, DOOR_LEAF_COLLIDER_DEPTH)
    const visibleCenterY = leafCenterY - leafH / 2 + visibleHeight / 2
    geometry.applyMatrix4(
      root.matrixWorld.clone().multiply(new THREE.Matrix4().makeTranslation(0, visibleCenterY, 0)),
    )
    return geometry
  }

  if (
    isOperationDoorType(node.doorType) &&
    (operationState ?? 0) >= OPERATION_DOOR_COLLIDER_OPEN_THRESHOLD
  ) {
    return null
  }

  const hingeX = node.hingesSide === 'right' ? leafW / 2 : -leafW / 2
  const swingDirectionSign = node.swingDirection === 'inward' ? 1 : -1
  const hingeDirectionSign = node.hingesSide === 'right' ? 1 : -1
  const clampedSwingAngle = Math.max(0, Math.min(Math.PI / 2, swingAngle ?? 0))
  const leafSwingRotation = clampedSwingAngle * swingDirectionSign * hingeDirectionSign

  const geometry = createBoxColliderGeometry(leafW, leafH, DOOR_LEAF_COLLIDER_DEPTH)
  const matrix = root.matrixWorld
    .clone()
    .multiply(new THREE.Matrix4().makeTranslation(hingeX, 0, 0))
    .multiply(new THREE.Matrix4().makeRotationY(leafSwingRotation))
    .multiply(new THREE.Matrix4().makeTranslation(-hingeX, leafCenterY, 0))

  geometry.applyMatrix4(matrix)
  return geometry
}

function buildRegisteredColliderNodeIds(nodes: SceneNodes) {
  const nodeIds = new Set<string>()

  for (const nodeId of sceneRegistry.nodes.keys()) {
    const node = nodes[nodeId as AnyNodeId]
    if (!node || !isGenericColliderNode(node)) continue
    if (shouldSkipColliderNode(node)) continue
    nodeIds.add(nodeId)
  }

  return nodeIds
}

type Part = {
  geometry: THREE.BufferGeometry
  position: THREE.BufferAttribute | THREE.InterleavedBufferAttribute
  revision: number
  index: THREE.BufferAttribute | null
  indexRevision?: number
  matrix: THREE.Matrix4
}

// The physics controller consumes world-space triangles. Renderer geometry is shared
// between instances, so never transform it or replace its picking BVH in place.
const prepared = new WeakMap<
  THREE.Object3D,
  {
    parts: Part[]
    collider: THREE.Mesh | null
    node: AnyNode
    doorAngle?: number
    doorOperation?: number
    matrix: THREE.Matrix4
  }
>()

function makeCollider(geometry: THREE.BufferGeometry) {
  computeGeometryBoundsTree(geometry)
  geometry.computeBoundingBox()
  const mesh = new THREE.Mesh(geometry, COLLIDER_MATERIAL)
  mesh.raycast = acceleratedRaycast
  mesh.userData = {
    type: 'STATIC',
    friction: 0.8,
    restitution: 0.05,
    excludeFloatHit: false,
    excludeCollisionCheck: false,
  }
  return mesh
}

function samePart(previous: Part | undefined, mesh: THREE.Mesh) {
  const geometry = mesh.geometry
  const position = geometry.getAttribute('position')
  return (
    previous?.geometry === geometry &&
    previous.position === position &&
    previous.revision === ('version' in position ? position.version : position.data.version) &&
    previous.index === geometry.index &&
    previous.indexRevision === geometry.index?.version &&
    previous.matrix.equals(mesh.matrixWorld)
  )
}

function partOf(mesh: THREE.Mesh): Part {
  const geometry = mesh.geometry
  const position = geometry.getAttribute('position')
  return {
    geometry,
    position,
    revision: 'version' in position ? position.version : position.data.version,
    index: geometry.index,
    indexRevision: geometry.index?.version,
    matrix: mesh.matrixWorld.clone(),
  }
}

function colliderFor(node: AnyNode, root: THREE.Object3D, sources: THREE.Mesh[]) {
  const previous = prepared.get(root)
  const door = node.type === 'door' ? useInteractive.getState().doors[node.id] : undefined
  if (
    previous?.node === node &&
    previous.doorAngle === door?.swingAngle &&
    previous.doorOperation === door?.operationState &&
    previous.matrix.equals(root.matrixWorld) &&
    previous.parts.length === sources.length &&
    sources.every((mesh, i) => samePart(previous.parts[i], mesh))
  ) {
    return previous.collider
  }
  let geometry: THREE.BufferGeometry | null
  if (node.type === 'door') {
    geometry = createDoorLeafColliderGeometry(root, node)
  } else if (
    node.type === 'item' &&
    ['oak-plants', 'oak-flowers', 'plants'].includes(node.asset.category) &&
    !node.asset.interactive &&
    !node.children.length &&
    sources.length &&
    Math.max(...getScaledDimensions(node).map(Math.abs)) <= 1.5 &&
    sources.some(
      (mesh) => (mesh.geometry.index?.count ?? mesh.geometry.getAttribute('position').count) > 3000,
    )
  ) {
    // Detailed leaves need precise editor picking, but only a footprint for walking.
    const box = new THREE.Box3()
    for (const mesh of sources) box.expandByObject(mesh)
    const size = box.getSize(new THREE.Vector3())
    const center = box.getCenter(new THREE.Vector3())
    geometry = createBoxColliderGeometry(size.x, size.y, size.z).translate(
      center.x,
      center.y,
      center.z,
    )
  } else {
    const parts = sources.map(cloneWorldGeometry).filter((part) => part !== null)
    geometry = parts.length > 1 ? mergeGeometries(parts, false) : (parts[0] ?? null)
    if (parts.length > 1) for (const part of parts) part.dispose()
  }
  const collider = geometry ? makeCollider(geometry) : null
  prepared.set(root, {
    node,
    parts: sources.map(partOf),
    matrix: root.matrixWorld.clone(),
    collider,
    doorAngle: door?.swingAngle,
    doorOperation: door?.operationState,
  })
  return collider
}

// Site and fallback floor extents depend on other nodes in the scene.
const floors = new WeakMap<
  THREE.Object3D,
  { nodes: SceneNodes; matrix: THREE.Matrix4; collider: THREE.Mesh | null }
>()

function floorCollider(node: SiteNode | LevelNode, nodes: SceneNodes) {
  const root = sceneRegistry.nodes.get(node.id)
  if (!root?.visible || !node.visible) return null
  root.updateWorldMatrix(true, false)
  const cached = floors.get(root)
  if (cached?.nodes === nodes && cached.matrix.equals(root.matrixWorld)) return cached.collider
  const geometry =
    node.type === 'site'
      ? createSiteGroundColliderGeometry(node, nodes)
      : createLevelFallbackFloorGeometry(node, nodes)
  const collider = geometry ? makeCollider(geometry) : null
  floors.set(root, { nodes, matrix: root.matrixWorld.clone(), collider })
  return collider
}

function* registeredColliders(nodes: SceneNodes, heldId?: string) {
  const ids = buildRegisteredColliderNodeIds(nodes)
  const roots = new Set<THREE.Object3D>()
  for (const id of ids) {
    const root = sceneRegistry.nodes.get(id)
    if (root) roots.add(root)
  }
  for (const id of ids) {
    if (id === heldId) continue
    const node = nodes[id as AnyNodeId]
    const root = sceneRegistry.nodes.get(id)
    if (!node || !root || !isEffectivelyVisible(root)) continue
    root.updateWorldMatrix(true, true)
    const sources: THREE.Mesh[] = []
    function visit(object: THREE.Object3D) {
      if (!object.visible || (object !== root && roots.has(object))) return
      if (
        isMesh(object) &&
        isColliderMaterialVisible(object.material) &&
        !SKIPPED_MESH_NAMES.has(object.name) &&
        object.geometry.getAttribute('position')?.count >= 3
      )
        sources.push(object)
      for (const child of object.children) visit(child)
    }
    if (node.type !== 'door') visit(root)
    yield colliderFor(node, root, sources)
  }
  const elevations = getLevelElevations(nodes)
  for (const id of sceneRegistry.byType.level!) {
    const level = nodes[id as AnyNodeId]
    if (level?.type === 'level' && elevations.get(level.id)?.baseY === 0)
      yield floorCollider(level, nodes)
  }
  for (const id of sceneRegistry.byType.site ?? []) {
    const site = nodes[id as AnyNodeId]
    if (site?.type === 'site') yield floorCollider(site, nodes)
  }
}

export function prepareWalkthrough() {
  let pending = registeredColliders(useScene.getState().nodes)
  let id: number
  const idle = typeof window.requestIdleCallback === 'function'
  function schedule() {
    id = idle ? window.requestIdleCallback(step) : window.setTimeout(step, 32)
  }
  function step(deadline?: IdleDeadline) {
    const start = performance.now()
    do {
      if (pending.next().done) return
    } while (performance.now() - start < 4 && (!deadline || deadline.timeRemaining() > 2))
    schedule()
  }
  function cancel() {
    if (idle) window.cancelIdleCallback(id)
    else window.clearTimeout(id)
  }
  schedule()
  const stop = subscribeSceneCommits(() => {
    cancel()
    pending = registeredColliders(useScene.getState().nodes)
    schedule()
  })
  return () => {
    stop()
    cancel()
  }
}

export function buildFirstPersonColliderWorldFromRegistry(
  heldId?: string,
): FirstPersonColliderWorld | null {
  const nodes = useScene.getState().nodes
  const meshes: THREE.Mesh[] = []
  for (const mesh of registeredColliders(nodes, heldId)) if (mesh) meshes.push(mesh)
  if (!meshes.length) return null
  const bounds = new THREE.Box3()
  for (const mesh of meshes) bounds.union(mesh.geometry.boundingBox!)
  return {
    meshes,
    bounds,
    dispose: () => {
      // This session only owns the list. The CPU-only trees live as long as their scene roots.
      meshes.length = 0
    },
  }
}

export function floorBelow(ray: THREE.Raycaster, point: THREE.Vector3, meshes: THREE.Mesh[]) {
  ray.set(point, DOWN)
  return ray.intersectObjects(meshes, false).find(({ face }) => !face || face.normal.dot(UP) > 0.2)
    ?.point.y
}

// Start the floor search at the lens, never above the roof or on a higher storey.
export function walkStart(
  camera: THREE.Camera,
  world: FirstPersonColliderWorld,
  centerHeight: number,
  eyeOffset: number,
  shoulder: THREE.Vector3 | null,
) {
  const position = camera.position.clone()
  const ray = new THREE.Raycaster()
  if (shoulder) {
    // Place the character in front of the shot. Stop short of a wall between
    // the lens and the intended shoulder, even if a floor exists beyond it.
    const direction = shoulder.clone().normalize().negate()
    let distance = shoulder.length()
    const floor = floorBelow(ray, position, world.meshes)
    if (floor !== undefined && direction.y < -0.1) {
      const toStandingEye = (position.y - floor - centerHeight - eyeOffset) / -direction.y
      distance = Math.max(distance, toStandingEye)
    }
    ray.set(position, direction)
    const obstacle = ray.intersectObjects(world.meshes, false)[0]
    if (obstacle) distance = Math.min(distance, Math.max(0, obstacle.distance - 0.35))
    position.addScaledVector(direction, distance)
    position.y = Math.min(camera.position.y, position.y)
  }
  const ground = floorBelow(ray, position, world.meshes)
  position.y = ground === undefined ? position.y - eyeOffset : ground + centerHeight
  return position
}

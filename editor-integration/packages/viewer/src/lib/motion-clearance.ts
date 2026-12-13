import { type AnyNode, getFloorPlacedElevation, sceneRegistry } from '@pascal-app/core'
import { nodeSceneFrame } from '@pascal-app/core/procedural-items'
import {
  Box3,
  Euler,
  type InstancedMesh,
  Matrix4,
  type Mesh,
  type Object3D,
  Quaternion,
  Triangle,
  Vector3,
} from 'three'
import { BATCHED_LAYER, SCENE_LAYER, SHADOW_ONLY_LAYER } from './layers'
import { proximityTree, queryTargets, triangleVisible } from './surface-query'

const margin = 0.0001
const axes = [new Vector3(1, 0, 0), new Vector3(0, 1, 0), new Vector3(0, 0, 1)]

function frameMatrix(id: string, nodes: Record<string, AnyNode>) {
  const { axes, position } = nodeSceneFrame(id, nodes)
  return new Matrix4()
    .makeBasis(...(axes.map((axis) => new Vector3(...axis)) as [Vector3, Vector3, Vector3]))
    .setPosition(...position)
}

function modelMeshes(root: Object3D, owners: Set<Object3D>, accept: (mesh: Mesh) => boolean) {
  const target = queryTargets([{ id: '', object: root }], {})[0]?.object ?? root
  const meshes: { mesh: Mesh; matrix: Matrix4; bounds: Box3 }[] = []
  target.updateWorldMatrix(true, true)
  const inverse = target.matrixWorld.clone().invert()
  const visit = (object: Object3D) => {
    if (object !== target && (owners.has(object) || object.userData.excludeSurfaceQuery)) return
    const mesh = object as Mesh
    if (
      mesh.isMesh &&
      (mesh.layers.isEnabled(SCENE_LAYER) ||
        mesh.layers.isEnabled(BATCHED_LAYER) ||
        mesh.layers.isEnabled(SHADOW_ONLY_LAYER)) &&
      mesh.geometry.getAttribute('position') &&
      accept(mesh)
    ) {
      if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox()
      const bounds = mesh.geometry.boundingBox
      const instances = (mesh as InstancedMesh).isInstancedMesh ? (mesh as InstancedMesh) : null
      for (let i = 0; bounds && i < (instances?.count ?? 1); i++) {
        const matrix = inverse.clone().multiply(mesh.matrixWorld)
        if (instances) {
          const local = new Matrix4()
          instances.getMatrixAt(i, local)
          matrix.multiply(local)
        }
        if (Math.abs(matrix.determinant()) > 1e-12) meshes.push({ mesh, matrix, bounds })
      }
    }
    for (const child of object.children) visit(child)
  }
  visit(target)
  return meshes
}

export type MotionBody = {
  center: Vector3
  half: Vector3
  rotation: Quaternion
  supportY: number
}

export function motionBody(
  bounds: Box3,
  position: readonly number[],
  rotation: readonly number[],
  scale: readonly number[],
): MotionBody {
  const orientation = new Quaternion().setFromEuler(
    new Euler(rotation[0], rotation[1], rotation[2]),
  )
  const multiplier = new Vector3().fromArray(scale)
  const center = bounds.getCenter(new Vector3()).multiply(multiplier).applyQuaternion(orientation)
  const half = bounds.getSize(new Vector3()).multiply(multiplier).multiplyScalar(0.5)
  half.set(Math.abs(half.x), Math.abs(half.y), Math.abs(half.z))
  return {
    center: center.add(new Vector3().fromArray(position)),
    half,
    rotation: orientation,
    supportY: position[1]!,
  }
}

function ownerBounds(node: AnyNode, root: Object3D | undefined, owners: Set<Object3D>) {
  const bounds = new Box3()
  if (root && root.userData.itemModelSettled !== false) {
    for (const mesh of modelMeshes(root, owners, () => true)) {
      bounds.union(mesh.bounds.clone().applyMatrix4(mesh.matrix))
    }
  }
  if (!bounds.isEmpty()) return bounds
  if (node.type !== 'item') return null
  const [width, height, depth] = node.asset.dimensions.map((size, axis) =>
    Math.abs(size * node.scale[axis]!),
  )
  return new Box3(
    new Vector3(-width! / 2, 0, -depth! / 2),
    new Vector3(width! / 2, height, depth! / 2),
  )
}

function isObstacle(node: AnyNode) {
  return [
    'item',
    'imported-mesh',
    'procedural-item',
    'shelf',
    'cabinet',
    'cabinet-module',
    'block',
    'wall',
    'slab',
    'ceiling',
    'railing',
    'roof',
    'roof-segment',
    'stair',
  ].includes(node.type)
}

export function createMotionClearance(
  node: AnyNode,
  levelId: string,
  nodes: Record<string, AnyNode>,
) {
  const owners = new Set(sceneRegistry.nodes.values())
  const bounds = ownerBounds(node, sceneRegistry.nodes.get(node.id), owners)
  const toLevel = frameMatrix(levelId, nodes).invert()
  const surfaces: {
    id: string
    mesh: Mesh
    matrix: Matrix4
    bounds: Box3
    slabTop?: number
  }[] = []
  for (const [id, root] of sceneRegistry.nodes) {
    const obstacle = nodes[id]
    if (!obstacle || !isObstacle(obstacle) || root.userData.itemModelSettled === false) continue
    let ancestor: AnyNode | undefined = obstacle
    const visited = new Set<string>()
    while (ancestor?.parentId && ancestor.id !== node.id && !visited.has(ancestor.id)) {
      visited.add(ancestor.id)
      ancestor = nodes[ancestor.parentId]
    }
    if (!ancestor || ancestor.id === node.id || visited.has(ancestor.id)) continue
    const railsOnly = obstacle.type === 'stair' && obstacle.stairType === 'straight'
    const meshes = modelMeshes(
      root,
      owners,
      (mesh) => !railsOnly || mesh.name.startsWith('stair-railing'),
    )
    if (!meshes.length) continue
    const frame = frameMatrix(id, nodes).premultiply(toLevel)
    if (obstacle.type === 'stair') {
      // The stair group is lifted by the floor system. Its static pose is finalized
      // with the same support function used to build the tread surfaces.
      const level = nodes[obstacle.parentId ?? '']
      if (level?.type === 'level') {
        frame.elements[13] += getFloorPlacedElevation({
          node: obstacle,
          nodes,
          position: obstacle.position,
          rotation: obstacle.rotation,
        })
      }
    }
    for (const { mesh, matrix, bounds } of meshes) {
      matrix.premultiply(frame)
      surfaces.push({
        id,
        mesh,
        matrix,
        bounds: bounds.clone().applyMatrix4(matrix),
        slabTop: obstacle.type === 'slab' ? frame.elements[13] + obstacle.elevation : undefined,
      })
    }
  }
  return {
    bounds,
    hasSurfaces: surfaces.length > 0,
    sweep(from: MotionBody, to: MotionBody) {
      let first: { id: string; fraction: number } | null = null
      for (const body of [from, to]) {
        const basis = new Matrix4().makeRotationFromQuaternion(body.rotation)
        const inverse = basis.clone().invert()
        inverse.setPosition(
          from.center.clone().negate().applyQuaternion(body.rotation.clone().invert()),
        )
        const shift = to.center
          .clone()
          .sub(from.center)
          .applyQuaternion(body.rotation.clone().invert())
        const half = body.half.clone().addScalar(-margin).max(new Vector3())
        const extent = new Box3(half.clone().negate(), half.clone()).union(
          new Box3(half.clone().negate().add(shift), half.clone().add(shift)),
        )
        const worldExtent = extent.clone().applyMatrix4(basis.setPosition(from.center))
        const localExtent = new Box3()
        const triangle = new Triangle()
        for (const surface of surfaces) {
          if (!worldExtent.intersectsBox(surface.bounds)) continue
          // Imported models can extend slightly below their floor placement origin.
          // The slab already supporting the pose is a floor contact, even in that case.
          if (
            surface.slabTop !== undefined &&
            surface.bounds.max.y <= surface.slabTop + margin &&
            surface.slabTop <= Math.min(from.supportY, to.supportY) + margin
          )
            continue
          const tree = proximityTree(surface.mesh.geometry)
          if (!tree) continue
          const matrix = inverse.clone().multiply(surface.matrix)
          tree.shapecast({
            intersectsBounds: (box) =>
              localExtent.copy(box).applyMatrix4(matrix).intersectsBox(extent),
            intersectsTriangle: (local, index) => {
              if (!triangleVisible(surface.mesh, index)) return false
              triangle.a.copy(local.a).applyMatrix4(matrix)
              triangle.b.copy(local.b).applyMatrix4(matrix)
              triangle.c.copy(local.c).applyMatrix4(matrix)
              const fraction = sweepTriangle(triangle, half, shift)
              if (fraction !== null && (!first || fraction < first.fraction)) {
                first = { id: surface.id, fraction }
              }
              return fraction === 0
            },
          })
        }
        if (from.rotation.equals(to.rotation) && from.half.equals(to.half)) break
      }
      return first as { id: string; fraction: number } | null
    },
  }
}

/** Separating axes of a box and a triangle, intersected over the sweep interval. */
function sweepTriangle(triangle: Triangle, half: Vector3, shift: Vector3) {
  const edges = [
    triangle.b.clone().sub(triangle.a),
    triangle.c.clone().sub(triangle.b),
    triangle.a.clone().sub(triangle.c),
  ]
  let first = 0
  let last = 1
  const crosses = (axis: Vector3) => {
    if (axis.lengthSq() < 1e-20) return true
    const a = axis.dot(triangle.a),
      b = axis.dot(triangle.b),
      c = axis.dot(triangle.c)
    const radius = Math.abs(axis.x) * half.x + Math.abs(axis.y) * half.y + Math.abs(axis.z) * half.z
    const min = Math.min(a, b, c) - radius
    const max = Math.max(a, b, c) + radius
    const speed = axis.dot(shift)
    if (Math.abs(speed) < 1e-12) return min <= 0 && max >= 0
    first = Math.max(first, Math.min(min / speed, max / speed))
    last = Math.min(last, Math.max(min / speed, max / speed))
    return first <= last
  }
  for (const axis of axes) if (!crosses(axis)) return null
  if (!crosses(edges[0]!.clone().cross(edges[1]!))) return null
  const axis = new Vector3()
  for (const edge of edges) {
    for (const basis of axes) if (!crosses(axis.crossVectors(edge, basis))) return null
  }
  return first
}

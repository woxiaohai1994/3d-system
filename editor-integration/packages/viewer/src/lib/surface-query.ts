import {
  Box3,
  type BufferGeometry,
  type InstancedMesh,
  type Intersection,
  Layers,
  type Line3,
  Matrix3,
  Matrix4,
  Mesh,
  Object3D,
  Ray,
  Raycaster,
  Sphere,
  Vector3,
} from 'three'
import { ExtendedTriangle, MeshBVH } from 'three-mesh-bvh'
import { setSurfaceRaycastLayers } from './layers'
import { visibleSurfaceTexel } from './surface-opacity'

export type SurfaceQueryTarget = { id: string; object: Object3D }
export type ModelSurfaceHit = {
  targetId: string
  point: [number, number, number]
  localPoint: [number, number, number]
  normal: [number, number, number]
  distance: number
  object: Object3D
  faceIndex?: number
  instanceId?: number
}
export type SurfaceQueryOptions = {
  /** Reuse the collision index for many rays against plain, unindexed meshes. */
  batch?: boolean
  /** Optional screen-space hit areas supplied by group renderers (e.g. thin wires).
   * These are not physical surfaces and must never affect placement or clearance. */
  pointer?: {
    caster: Raycaster
    onHit: (hit: Pick<ModelSurfaceHit, 'targetId' | 'point' | 'localPoint' | 'distance'>) => void
  }
  /** For clearance checks, include registered motion and report conservative clearance. */
  includeMotion?: boolean
  /** Report the nearest visible hit per mesh without changing the closest hit returned. */
  onSurface?: (
    hit: Pick<ModelSurfaceHit, 'targetId' | 'object' | 'distance' | 'instanceId'>,
  ) => void
  near?: number
  far?: number
  exclude?: ReadonlySet<Object3D>
  accept?: (object: Object3D) => boolean
}
export type ModelSurfaceProximity = ModelSurfaceHit & {
  moving?: boolean
  segmentPoint: [number, number, number]
}

/**
 * Search normalized travel using a bound on world-space displacement per
 * unit phase. A midpoint with enough clearance eliminates an entire interval.
 * Treat unresolved gaps within 0.2 mm (or the depth limit) conservatively.
 */
export function sweepContact(
  travel: number,
  test: (phase: number, padding: number, canRefine: boolean) => boolean | 'refine',
): boolean {
  function visit(phase: number, half: number, depth: number): boolean {
    const padding = travel * half
    const canRefine = padding > 0.0002 && depth < 15
    const contact = test(phase, padding, canRefine)
    if (contact !== 'refine') return contact
    if (!canRefine) return true
    const next = half / 2
    return visit(phase - next, next, depth + 1) || visit(phase + next, next, depth + 1)
  }
  return visit(0, 1, 0)
}

/** Bound the spectral norm by the largest row sum of MᵀM, including shear. */
export function surfaceStretch(world: Matrix4) {
  const [x, y, z] = [0, 1, 2].map((i) => new Vector3().setFromMatrixColumn(world, i)) as [
    Vector3,
    Vector3,
    Vector3,
  ]
  const xy = Math.abs(x.dot(y)),
    xz = Math.abs(x.dot(z)),
    yz = Math.abs(y.dot(z))
  return Math.sqrt(Math.max(x.lengthSq() + xy + xz, y.lengthSq() + xy + yz, z.lengthSq() + xz + yz))
}

export type InstanceSweep = {
  /** Rigid local transform over [-1, 1], independent of the animation clock. */
  matrixAt: (index: number, phase: number, target: Matrix4) => void
  /** Upper bound on local point travel per unit phase at the given pivot radius. */
  travel: (index: number, radius: number) => number
  /** Optional enclosing capsule in geometry coordinates, for tighter culling. */
  capsule?: { a: Vector3; b: Vector3; radius: number }
}
const sweeps = new WeakMap<
  Object3D,
  { matrixAt: InstanceSweep['matrixAt']; ranges: { box: Box3; travel: number }[] }
>()

function instanceRanges(bounds: Box3, count: number, motion: InstanceSweep) {
  const radius = Math.hypot(
    ...(['x', 'y', 'z'] as const).map((k) =>
      Math.max(Math.abs(bounds.min[k]), Math.abs(bounds.max[k])),
    ),
  )
  const matrix = new Matrix4()
  const hull = motion.capsule
  const point = new Vector3()
  return Array.from({ length: count }, (_, i) => {
    motion.matrixAt(i, 0, matrix)
    const travel = motion.travel(i, radius)
    const box = bounds.clone().applyMatrix4(matrix).expandByScalar(travel)
    if (travel && hull) {
      // Cover the spaces between poses as well as the poses themselves.
      // The capsule's rotationally invariant radius does not travel.
      const steps = 12
      const expansion =
        hull.radius * surfaceStretch(matrix) +
        motion.travel(i, Math.max(hull.a.length(), hull.b.length())) / steps
      box.makeEmpty()
      for (let j = 0; j < steps; j++) {
        motion.matrixAt(i, (2 * j + 1) / steps - 1, matrix)
        box.expandByPoint(point.copy(hull.a).applyMatrix4(matrix))
        box.expandByPoint(point.copy(hull.b).applyMatrix4(matrix))
      }
      box.expandByScalar(expansion)
    }
    return { box, travel }
  })
}

export function registerInstanceSweep(mesh: InstancedMesh, motion: InstanceSweep) {
  const shape = mesh.geometry
  if (!shape.boundingBox) shape.computeBoundingBox()
  const bounds = shape.boundingBox!
  if (!mesh.count || bounds.isEmpty()) return
  const ranges = instanceRanges(bounds, mesh.count, motion)
  const full = new Box3()
  for (const range of ranges) full.union(range.box)
  // Three caches the first frame's box. Both frustum culling and bounded
  // proximity must see the complete travel, even when the mesh swings away.
  mesh.boundingBox = full
  mesh.boundingSphere = full.getBoundingSphere(new Sphere())
  sweeps.set(mesh, { matrixAt: motion.matrixAt, ranges })
}

/** Return original instance indices, including non-adjacent pairs at a turn.
 * All instances in a batch share one clock. Combining unrelated times would
 * reject objects which always move together and never touch. */
export function repeatedSurfaceContact(
  parts: readonly { geometry: BufferGeometry; transform: Matrix4 }[],
  bounds: Box3,
  instances: readonly Matrix4[],
  motion?: InstanceSweep,
  capturePhase?: (phase: number) => void,
): [number, number] | undefined {
  if (!parts.length || instances.length < 2 || bounds.isEmpty()) return
  const ranges = motion && instanceRanges(bounds, instances.length, motion)
  const region = new Box3()
  const entries = instances.map((matrix, index) => {
    const range = ranges?.[index]
    const box = range?.box ?? bounds.clone().applyMatrix4(matrix)
    region.union(box)
    return { box, index, matrix, travel: range?.travel ?? 0 }
  })
  const { x, y, z } = region.getSize(new Vector3())
  const axis = x >= y && x >= z ? 'x' : y >= z ? 'y' : 'z'
  entries.sort((a, b) => a.box.min[axis] - b.box.min[axis])
  const first = new Matrix4(),
    second = new Matrix4()
  const inverse = new Matrix4(),
    local = new Matrix4()
  const leftBox = new Box3(),
    rightBox = new Box3()
  // For small instances a separating projection costs less than traversing
  // both trees. A gap along any unit axis bounds the 3D gap from below.
  const center = bounds.getCenter(new Vector3())
  const direction = new Vector3(),
    origin = new Vector3()
  const vertices =
    motion &&
    parts.reduce((n, p) => n + (p.geometry.getAttribute('position')?.count ?? 0), 0) <= 512
      ? parts.flatMap(({ geometry, transform }) => {
          const p = geometry.getAttribute('position')
          return Array.from({ length: p?.count ?? 0 }, (_, i) =>
            new Vector3().fromBufferAttribute(p, i).applyMatrix4(transform),
          )
        })
      : undefined
  const projection = (pose: Matrix4, sign: number) => {
    const m = pose.elements,
      { x, y, z } = direction
    const dx = sign * (m[0] * x + m[1] * y + m[2] * z)
    const dy = sign * (m[4] * x + m[5] * y + m[6] * z)
    const dz = sign * (m[8] * x + m[9] * y + m[10] * z)
    let far = -Infinity
    for (const p of vertices!) far = Math.max(far, p.x * dx + p.y * dy + p.z * dz)
    return far + sign * (m[12] * x + m[13] * y + m[14] * z)
  }
  const otherHit = { point: new Vector3(), distance: 0, faceIndex: 0 }
  const separating = new Vector3()
  const targets = new Map<BufferGeometry, BufferGeometry>()
  for (let i = 0; i < entries.length; i++) {
    const a = entries[i]!
    for (let j = i + 1; j < entries.length; j++) {
      const b = entries[j]!
      if (b.box.min[axis] > a.box.max[axis]) break
      if (!a.box.intersectsBox(b.box)) continue
      separating.set(0, 0, 0)
      let witness = 0
      const contact = sweepContact(a.travel + b.travel, (phase, padding, refine) => {
        witness = phase
        if (motion && a.travel) motion.matrixAt(a.index, phase, first)
        else first.copy(a.matrix)
        if (motion && b.travel) motion.matrixAt(b.index, phase, second)
        else second.copy(b.matrix)
        leftBox.copy(bounds).applyMatrix4(first)
        rightBox.copy(bounds).applyMatrix4(second)
        if (!leftBox.intersectsBox(rightBox)) {
          if (!leftBox.expandByScalar(padding).intersectsBox(rightBox)) return false
          if (refine) return 'refine'
        }
        if (padding && vertices?.length) {
          origin.copy(center).applyMatrix4(first)
          direction.copy(center).applyMatrix4(second).sub(origin).normalize()
          let gap = -projection(second, -1) - projection(first, 1)
          if (gap > padding) return false
          if (gap <= 0) {
            origin.setFromMatrixPosition(first)
            direction.setFromMatrixPosition(second).sub(origin).normalize()
            gap = -projection(second, -1) - projection(first, 1)
            if (gap > padding) return false
          }
          // A closest pair found on the preceding interval often separates
          // the same two shapes nearby. Only reuse the direction and always
          // measure the complete geometry again at the new time.
          if (separating.lengthSq()) {
            direction.copy(separating)
            gap = Math.max(gap, -projection(second, -1) - projection(first, 1))
            if (gap > padding) return false
          }
          if (gap > 0 && refine) return 'refine'
        }
        let possible = false
        for (const left of parts) {
          inverse.multiplyMatrices(first, left.transform).invert()
          const reach = padding && padding * surfaceStretch(inverse)
          for (const right of parts) {
            local.multiplyMatrices(inverse, second).multiply(right.transform)
            if (!reach || (refine && padding > 0.025)) {
              if (surfacesIntersect(left.geometry, right.geometry, local)) return true
              if (refine) possible = true
              continue
            }
            const source = proximityTree(left.geometry)
            if (!source) continue
            let target = targets.get(right.geometry)
            if (!target) {
              const tree = proximityTree(right.geometry)
              if (!tree) continue
              // closestPointToGeometry reads the other tree from its geometry.
              // Supply a local view without replacing a renderer-owned boundsTree.
              target = Object.create(right.geometry, {
                boundsTree: { value: tree },
                boundingBox: { value: tree.getBoundingBox(new Box3()) },
              }) as BufferGeometry
              targets.set(right.geometry, target)
            }
            const gap = source.closestPointToGeometry(
              target,
              local,
              undefined,
              otherHit,
              reach,
              reach,
            )
            if (!gap) continue
            if (vertices?.length && gap.distance > 0) {
              separating
                .copy(otherHit.point)
                .applyMatrix4(local)
                .sub(gap.point)
                .transformDirection(left.transform)
                .transformDirection(first)
            }
            if (gap.distance > reach) continue
            if (!refine || gap.distance === 0) return true
            possible = true
          }
        }
        return possible ? 'refine' : false
      })
      if (contact) {
        capturePhase?.(witness)
        return [Math.min(a.index, b.index), Math.max(a.index, b.index)]
      }
    }
  }
}

export function createBoundedSurfaceProximityQuery(
  targets: readonly (SurfaceQueryTarget & { coarseBounds?: Box3 })[],
  options: SurfaceQueryOptions = {},
) {
  const proximity = surfaceProximity(new WeakMap())
  // One synchronous validation can query thousands of segments against the same scene.
  const bounds = new Map<Object3D, Box3>()
  const region = new Box3()
  return (segment: Line3, maxDistance: number, skipId?: string | ReadonlySet<string>) => {
    region.setFromPoints([segment.start, segment.end]).expandByScalar(maxDistance)
    // An excluded child is still traversable through its parent's subtree.
    // Keep the child out of the second pass, without losing registered
    // descendants with their own distinct owner.
    const skipped = skipId ? new Set<Object3D>() : undefined
    const nearby = targets.filter((target) => {
      if (typeof skipId === 'string' ? target.id === skipId : skipId?.has(target.id)) {
        // Procedural targets own detached meshes, created lazily on demand.
        if (!target.coarseBounds) skipped?.add(target.object)
        return false
      }
      // Procedural surfaces can defer mesh construction until the first near probe.
      if (target.coarseBounds && !target.coarseBounds.intersectsBox(region)) return false
      const object = target.object
      if (!bounds.has(object)) {
        object.updateWorldMatrix(true, true)
        // An instanced owner's pick node can be empty. Without the detached
        // bounds every probe traverses every instance and builds distant BVHs.
        const source = sources.has(object) ? queryTargets([target], options)[0]?.object : object
        bounds.set(object, source ? new Box3().setFromObject(source) : new Box3())
      }
      const box = bounds.get(object)!
      return box.isEmpty() || box.intersectsBox(region)
    })
    if (!nearby.length) return null
    if (!skipped?.size) return proximity(segment, maxDistance, nearby, options)
    const eligible = new Set(nearby.map((target) => target.object))
    return proximity(segment, maxDistance, nearby, {
      ...options,
      accept(object) {
        for (let p: Object3D | null = object; p; p = p.parent) {
          if (skipped.has(p)) return false
          if (eligible.has(p)) break
        }
        return options.accept?.(object) !== false
      },
    })
  }
}

/** Contact between two modeled shells, in the first geometry's local frame.
 * Uses the same revision-aware, indirect trees as the segment clearance query.
 * A fully enclosed shell with no touching triangles is separate. */
export function surfacesIntersect(a: BufferGeometry, b: BufferGeometry, bToA: Matrix4): boolean {
  const left = proximityTree(a)
  const right = proximityTree(b)
  if (!left || !right) return false
  return left.bvhcast(right, bToA, {
    intersectsTriangles: (u, v) => u.intersectsTriangle(v),
  })
}

const proximityTrees = new WeakMap<
  BufferGeometry,
  {
    position: unknown
    index: unknown
    revision: string
    tree: MeshBVH
  }
>()

export function proximityTree(geometry: BufferGeometry) {
  const position = geometry.getAttribute('position')
  if (!position || position.count < 3) return null
  const version = 'version' in position ? position.version : position.data.version
  const revision = JSON.stringify([
    version,
    position.count,
    geometry.index?.version,
    geometry.index?.count,
    geometry.drawRange,
    geometry.groups,
  ])
  const cached = proximityTrees.get(geometry)
  if (
    cached?.position === position &&
    cached.index === geometry.index &&
    cached.revision === revision
  )
    return cached.tree
  // An indirect tree leaves render indices and material groups untouched.
  const tree = new MeshBVH(geometry, { indirect: true, setBoundingBox: false })
  proximityTrees.set(geometry, { position, index: geometry.index, revision, tree })
  return tree
}

export function triangleVisible(mesh: Mesh, triangleIndex: number) {
  const start = triangleIndex * 3
  const range = mesh.geometry.drawRange
  if (start < range.start || start + 3 > range.start + range.count) return false
  const visible = (material: import('three').Material | undefined) =>
    material && material.visible && !(material.transparent && material.opacity === 0)
  if (!Array.isArray(mesh.material)) return visible(mesh.material)
  return mesh.geometry.groups.some(
    (group) =>
      start >= group.start &&
      start + 3 <= group.start + group.count &&
      visible((mesh.material as import('three').Material[])[group.materialIndex ?? 0]),
  )
}

/** World-space distance to modeled surfaces; this is not a closed-solid containment test. */
export function createSurfaceProximityQuery() {
  return surfaceProximity()
}

// Only a single synchronous bounded query is allowed to cache static poses.
function surfaceProximity(staticInstances?: WeakMap<InstancedMesh, Box3[]>) {
  const layers = new Layers()
  setSurfaceRaycastLayers(layers)
  const meshBounds = staticInstances && new WeakMap<Mesh, Box3>()
  const inverse = new Matrix4()
  const triangle = new ExtendedTriangle()
  const surfacePoint = new Vector3(),
    segmentPoint = new Vector3(),
    normal = new Vector3()
  const matrix = new Matrix4(),
    instance = new Matrix4(),
    box = new Box3(),
    paddedBox = new Box3(),
    localBox = new Box3(),
    searchBox = new Box3()
  const ray = new Ray()
  return (
    segment: Line3,
    maxDistance: number,
    targets: readonly SurfaceQueryTarget[],
    options: SurfaceQueryOptions = {},
  ): ModelSurfaceProximity | null => {
    if (
      !Number.isFinite(maxDistance) ||
      maxDistance < 0 ||
      ![...segment.start.toArray(), ...segment.end.toArray()].every(Number.isFinite)
    )
      return null
    targets = queryTargets(targets, options)
    const length = segment.distance()
    ray.origin.copy(segment.start)
    segment.delta(ray.direction).normalize()
    searchBox.setFromPoints([segment.start, segment.end]).expandByScalar(maxDistance)
    const visited = new Set<Object3D>()
    const owners = new Map(targets.map((target) => [target.object, target.id]))
    let result: ModelSurfaceProximity | null = null
    let nearest = maxDistance
    for (const target of targets) {
      target.object.updateWorldMatrix(true, true)
      target.object.traverse((object) => {
        const mesh = object as Mesh
        if (
          !mesh.isMesh ||
          visited.has(mesh) ||
          !layers.test(mesh.layers) ||
          !surfaceEligible(mesh, options)
        )
          return
        visited.add(mesh)
        let owner = object
        while (!owners.has(owner) && owner.parent) owner = owner.parent
        const targetId = owners.get(owner)
        if (!targetId || Math.abs(owner.matrixWorld.determinant()) < 1e-12) return
        const instances = 'isInstancedMesh' in mesh ? (mesh as InstancedMesh) : null
        // Large assemblies can surround the probe even when almost all
        // of their meshes are distant. Reject those before constructing BVHs.
        if (meshBounds && !instances && mesh.geometry.boundingBox) {
          let world = meshBounds.get(mesh)
          if (!world) {
            world = mesh.geometry.boundingBox.clone().applyMatrix4(mesh.matrixWorld)
            meshBounds.set(mesh, world)
          }
          if (!world.intersectsBox(searchBox)) return
        }
        const tree = proximityTree(mesh.geometry)
        if (!tree) return
        const sweep = options.includeMotion && instances ? sweeps.get(mesh) : undefined
        const stretch = sweep ? surfaceStretch(mesh.matrixWorld) : 0
        let poses: Box3[] | undefined
        if (instances && !sweep && staticInstances && instances.count > 1 && !sweeps.has(mesh)) {
          poses = staticInstances.get(instances)
          if (!poses) {
            if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox()
            poses = Array.from({ length: instances.count }, (_, k) => {
              instances.getMatrixAt(k, instance)
              return mesh.geometry.boundingBox!.clone().applyMatrix4(instance)
            })
            staticInstances.set(instances, poses)
          }
        }
        if (sweep || poses)
          localBox.copy(searchBox).applyMatrix4(matrix.copy(mesh.matrixWorld).invert())
        let i = 0
        const probe = (phase: number, padding: number, refine: boolean) => {
          const range = sweep?.ranges[i]
          matrix.copy(mesh.matrixWorld)
          if (instances) {
            if (sweep && range) sweep.matrixAt(i, phase, instance)
            else instances.getMatrixAt(i, instance)
            matrix.multiply(instance)
          }
          if (Math.abs(matrix.determinant()) < 1e-12) return false
          let possible = false,
            hit = false
          const region = padding ? paddedBox.copy(searchBox).expandByScalar(padding) : searchBox
          // Transform the query once per pose instead of transforming every BVH node.
          box.copy(region).applyMatrix4(inverse.copy(matrix).invert()).expandByScalar(1e-9)
          tree.shapecast({
            intersectsBounds: (bounds) => box.intersectsBox(bounds),
            intersectsTriangle: (local, index) => {
              if (!triangleVisible(mesh, index)) return false
              triangle.a.copy(local.a).applyMatrix4(matrix)
              triangle.b.copy(local.b).applyMatrix4(matrix)
              triangle.c.copy(local.c).applyMatrix4(matrix)
              triangle.needsUpdate = true
              let distance: number
              // Edge/end-point distance alone misses a segment piercing a triangle's interior.
              const crossing =
                length > 1e-12 &&
                ray.intersectTriangle(triangle.a, triangle.b, triangle.c, false, surfacePoint)
              if (crossing && surfacePoint.distanceTo(segment.start) <= length + 1e-9) {
                segmentPoint.copy(surfacePoint)
                distance = 0
              } else if (length <= 1e-12) {
                triangle.closestPointToPoint(segment.start, surfacePoint)
                segmentPoint.copy(segment.start)
                distance = surfacePoint.distanceTo(segmentPoint)
              } else distance = triangle.closestPointToSegment(segment, surfacePoint, segmentPoint)
              if (!Number.isFinite(distance) || distance > nearest + padding) return false
              if (refine && distance >= nearest - 1e-6) {
                possible = true
                return true
              }
              const clearance = refine ? distance : Math.max(0, distance - padding)
              if (result && clearance >= nearest) return false
              nearest = clearance
              hit = true
              if (distance > 1e-9) normal.copy(segmentPoint).sub(surfacePoint).normalize()
              else {
                triangle.getNormal(normal)
                if (normal.dot(ray.direction) > 0) normal.negate()
              }
              result = {
                targetId,
                object,
                distance: clearance,
                ...(range?.travel ? { moving: true } : {}),
                point: surfacePoint.toArray(),
                segmentPoint: segmentPoint.toArray(),
                localPoint: owner.worldToLocal(surfacePoint.clone()).toArray(),
                normal: normal.toArray(),
                ...(instances ? { instanceId: i } : {}),
              }
              return false
            },
          })
          return hit || !possible ? hit : 'refine'
        }
        for (; i < (instances?.count ?? 1); i++) {
          const range = sweep?.ranges[i]
          if (result && nearest === 0) break
          const bounds = range?.box ?? poses?.[i]
          if (bounds && !bounds.intersectsBox(localBox)) continue
          if (range?.travel) sweepContact(range.travel * stretch, probe)
          else probe(0, 0, false)
        }
      })
    }
    return result
  }
}

const sources = new WeakMap<Object3D, () => Object3D>()

/** Register a detached, owner-local query mesh for collectively rendered models. */
export function registerSurfaceSource(owner: Object3D, source: () => Object3D) {
  sources.set(owner, source)
  return () => {
    if (sources.get(owner) === source) sources.delete(owner)
  }
}

export function queryTargets(targets: readonly SurfaceQueryTarget[], options: SurfaceQueryOptions) {
  return targets.flatMap((target) => {
    const factory = sources.get(target.object)
    if (!factory) return [target]
    if (!surfaceEligible(target.object, { ...options, accept: undefined })) return []
    target.object.updateWorldMatrix(true, false)
    const object = factory()
    if (object.parent) throw new Error('Surface query sources must be detached and owner-local.')
    object.matrixAutoUpdate = false
    object.matrix.copy(target.object.matrixWorld)
    object.matrixWorldNeedsUpdate = true
    object.updateWorldMatrix(false, true)
    return [{ id: target.id, object }]
  })
}

export function createSurfaceQuery() {
  const raycaster = new Raycaster()
  setSurfaceRaycastLayers(raycaster.layers)
  const instanceMatrix = new Matrix4()
  const normalMatrix = new Matrix3()
  const batchCaster = new Raycaster()

  function intersections(mesh: Mesh, batch?: boolean) {
    // Detached sources and newly loaded assets can precede the scene BVH pass.
    // Keep renderer-owned raycasts, deformations and material group semantics intact.
    if (
      !batch ||
      mesh.raycast !== Mesh.prototype.raycast ||
      mesh.getVertexPosition !== Mesh.prototype.getVertexPosition ||
      mesh.userData.excludeFromBvh ||
      mesh.morphTargetInfluences ||
      mesh.geometry.morphAttributes.position?.length ||
      mesh.geometry.groups.length ||
      Array.isArray(mesh.material)
    )
      return raycaster.intersectObject(mesh, false)
    if (!raycaster.layers.test(mesh.layers) || !mesh.geometry.drawRange.count) return []
    const hits: Intersection[] = []
    // Clip in world space even under skewed parent scales. A nearer cutout can
    // expose another triangle on the very same mesh, so keep all sorted hits.
    batchCaster.ray.copy(raycaster.ray)
    proximityTree(mesh.geometry)?.raycastObject3D(mesh, batchCaster, hits)
    return hits
      .filter(({ distance }) => distance >= raycaster.near && distance <= raycaster.far)
      .sort((a, b) => a.distance - b.distance)
  }

  return (ray: Ray, targets: readonly SurfaceQueryTarget[], options: SurfaceQueryOptions = {}) => {
    if (
      !ray.origin.toArray().every(Number.isFinite) ||
      !ray.direction.toArray().every(Number.isFinite) ||
      ray.direction.lengthSq() < 1e-12
    )
      return null
    raycaster.ray.copy(ray)
    raycaster.ray.direction.normalize()
    raycaster.near = options.near ?? 0
    raycaster.far = options.far ?? Infinity
    if (raycaster.near < 0 || raycaster.far < raycaster.near) return null
    targets = queryTargets(targets, options)
    let result: ModelSurfaceHit | null = null
    const visited = new Set<Object3D>()
    const owners = new Map(targets.map((target) => [target.object, target.id]))
    for (const target of targets) {
      target.object.updateWorldMatrix(true, true)
      target.object.traverse((object) => {
        const mesh = object as Mesh
        const pointer = options.pointer
        if (
          !mesh.isMesh &&
          (!pointer || !('isGroup' in object) || object.raycast === Object3D.prototype.raycast)
        )
          return
        if (visited.has(object) || !surfaceEligible(object, options)) return
        visited.add(object)
        let owner = object
        while (!owners.has(owner) && owner.parent) owner = owner.parent
        const targetId = owners.get(owner)
        if (!targetId || Math.abs(owner.matrixWorld.determinant()) < 1e-12) return
        if (!mesh.isMesh) {
          const hit = pointer?.caster.intersectObject(object, false)[0]
          if (hit && hit.distance >= raycaster.near && hit.distance <= raycaster.far) {
            pointer?.onHit({
              targetId,
              distance: hit.distance,
              point: hit.point.toArray(),
              localPoint: owner.worldToLocal(hit.point.clone()).toArray(),
            })
          }
          return
        }
        for (const hit of intersections(mesh, options.batch)) {
          if (!hit.face) continue
          if (!options.onSurface && result && hit.distance >= result.distance) break
          const material = Array.isArray(mesh.material)
            ? mesh.material[hit.face.materialIndex]
            : mesh.material
          if (!material || !material.visible || (material.transparent && material.opacity === 0))
            continue
          if (!visibleSurfaceTexel(material, hit)) continue
          // intersectObject returns distances in ascending order, even on a multi-slot mesh.
          options.onSurface?.({
            targetId,
            object,
            distance: hit.distance,
            instanceId: hit.instanceId,
          })
          if (result && hit.distance >= result.distance) break
          instanceMatrix.copy(object.matrixWorld)
          if (hit.instanceId !== undefined && 'getMatrixAt' in mesh) {
            const local = new Matrix4()
            ;(mesh as import('three').InstancedMesh).getMatrixAt(hit.instanceId, local)
            instanceMatrix.multiply(local)
          }
          const normal = new Vector3()
            .copy(hit.face.normal)
            .applyNormalMatrix(normalMatrix.getNormalMatrix(instanceMatrix))
            .normalize()
          if (normal.dot(raycaster.ray.direction) > 0) normal.negate()
          result = {
            targetId,
            point: hit.point.toArray(),
            localPoint: owner.worldToLocal(hit.point.clone()).toArray(),
            normal: normal.toArray(),
            distance: hit.distance,
            object,
            ...(hit.faceIndex == null ? {} : { faceIndex: hit.faceIndex }),
            ...(hit.instanceId === undefined ? {} : { instanceId: hit.instanceId }),
          }
          break
        }
      })
    }
    return result as ModelSurfaceHit | null
  }
}

function surfaceEligible(object: Object3D, options: SurfaceQueryOptions): boolean {
  for (let current: Object3D | null = object; current; current = current.parent) {
    if (
      !current.visible ||
      current.userData.wallHidden === true ||
      current.userData.excludeSurfaceQuery === true ||
      options.exclude?.has(current)
    )
      return false
  }
  return options.accept?.(object) !== false
}

export function getSurfaceBounds(
  targets: readonly SurfaceQueryTarget[],
  options: SurfaceQueryOptions = {},
  worldToFrame?: Matrix4,
  // Called only for rendered triangles. The vectors are scratch values reused on the next call.
  visitTriangle?: (a: Vector3, b: Vector3, c: Vector3) => void,
): Box3 | null {
  const result = new Box3()
  const matrix = new Matrix4(),
    instance = new Matrix4(),
    point = new Vector3()
  const layers = new Layers()
  setSurfaceRaycastLayers(layers)
  const visited = new Set<Object3D>()
  for (const { object: root } of queryTargets(targets, options)) {
    root.updateWorldMatrix(true, true)
    root.traverse((object) => {
      const mesh = object as Mesh
      if (
        !mesh.isMesh ||
        visited.has(mesh) ||
        !layers.test(mesh.layers) ||
        !surfaceEligible(mesh, options) ||
        Math.abs(mesh.matrixWorld.determinant()) < 1e-12
      )
        return
      visited.add(mesh)
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
      if (!materials.some((m) => m.visible && !(m.transparent && m.opacity === 0))) return
      const position = mesh.geometry.getAttribute('position')
      if (!position) return
      const index = mesh.geometry.index
      const count = index?.count ?? position.count
      const vertices = new Set<number>()
      const triangle = visitTriangle
        ? ([new Vector3(), new Vector3(), new Vector3()] as const)
        : undefined
      if (!triangle)
        for (let start = 0; start + 2 < count; start += 3) {
          if (!triangleVisible(mesh, start / 3)) continue
          for (let offset = 0; offset < 3; offset++)
            vertices.add(index ? index.getX(start + offset) : start + offset)
        }
      const instances = 'isInstancedMesh' in mesh ? (mesh as import('three').InstancedMesh) : null
      // Fit transformed drawn vertices: rotating an already fitted box includes empty corners.
      for (let i = 0; i < (instances?.count ?? 1); i++) {
        matrix.copy(mesh.matrixWorld)
        if (instances) {
          instances.getMatrixAt(i, instance)
          matrix.multiply(instance)
        }
        if (worldToFrame) matrix.premultiply(worldToFrame)
        if (triangle && visitTriangle) {
          for (let start = 0; start + 2 < count; start += 3) {
            if (!triangleVisible(mesh, start / 3)) continue
            for (let k = 0; k < 3; k++) {
              const vertex = index ? index.getX(start + k) : start + k
              result.expandByPoint(
                mesh.getVertexPosition(vertex, triangle[k]!).applyMatrix4(matrix),
              )
            }
            visitTriangle(...triangle)
          }
        } else
          for (const vertex of vertices) {
            mesh.getVertexPosition(vertex, point).applyMatrix4(matrix)
            result.expandByPoint(point)
          }
      }
    })
  }
  return result.isEmpty() ||
    ![...result.min.toArray(), ...result.max.toArray()].every(Number.isFinite)
    ? null
    : result
}

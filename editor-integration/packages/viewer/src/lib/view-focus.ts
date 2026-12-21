import {
  type AmbientLight,
  Box3,
  Matrix4,
  type Camera,
  type Material,
  type Mesh,
  MeshBasicMaterial,
  type Object3D,
  Ray,
  Raycaster,
  type Scene,
  Vector2,
  Vector3,
} from 'three'
import { BATCHED_LAYER, SCENE_LAYER } from './layers'
import { createSurfaceQuery, queryTargets } from './surface-query'
import { getSceneHiddenReasons } from './scene-visibility'

/** Pick the part of a projected guide under the pointer, even behind a solid.
 * Only the focus changes. Placement and surface picking stay independent. */
export function pickViewFocus(
  camera: Camera,
  ray: Ray,
  pointer: Vector2,
  viewport: { width: number; height: number },
  runs: readonly (readonly (readonly [number, number, number])[])[],
  radius = 12,
) {
  const start = new Vector3(),
    end = new Vector3(),
    world = new Vector3(),
    screen = new Vector3()
  let best = radius * radius,
    depth = Infinity,
    result: Vector3 | undefined
  for (const run of runs) {
    if (run.length < 2) continue
    start.fromArray(run[0]!)
    for (let i = 1; i < run.length; i++) {
      end.fromArray(run[i]!)
      if (start.equals(end)) continue
      ray.distanceSqToSegment(start, end, undefined, world)
      start.copy(end)
      screen.copy(world).project(camera)
      if (Math.abs(screen.z) > 1 || !Number.isFinite(screen.z)) continue
      const dx = ((screen.x - pointer.x) * viewport.width) / 2
      const dy = ((screen.y - pointer.y) * viewport.height) / 2
      const d = dx * dx + dy * dy
      if (d > best || (d === best && screen.z >= depth)) continue
      best = d
      depth = screen.z
      result = world.clone()
    }
  }
  return result
}

type FocusHit = { targetId?: string; object: Object3D; distance: number; instanceId?: number }
type ViewFocus = {
  camera: Camera
  point: () => Vector3 | undefined
  selection?: {
    ids: ReadonlySet<string>
    roots: Set<Object3D>
    isolate?: { ambientFloor?: number }
    surroundings?: readonly Surrounding[]
  }
  passThrough?: boolean
  cast: (ray: Ray, far: number, onSurface: (hit: FocusHit) => void) => FocusHit | null
}
type Preview = {
  source: Material | Material[]
  faded: Material | Material[]
  opacity: number
}
type FocusEntry = ViewFocus & {
  targets: Set<string>
  visibility?: ReturnType<typeof foreground>
  blockers: Set<Mesh>
  previews: Map<Mesh, Preview>
}
const requests = new WeakMap<Scene, Set<FocusEntry>>()

function release({ faded }: Preview) {
  for (const m of Array.isArray(faded) ? faded : [faded]) m.dispose()
}

/** Follow the active world-space point only. Hidden parts of a closed loop
 * must not keep the entire model transparent when its near side is in focus. */
export function registerViewFocus(scene: Scene, focus: ViewFocus) {
  let stack = requests.get(scene)
  if (!stack) {
    stack = new Set()
    requests.set(scene, stack)
  }
  const entry: FocusEntry = {
    ...focus,
    targets: new Set(),
    blockers: new Set(),
    previews: new Map(),
  }
  // For an instance whose scene node is a picking proxy, show its own
  // geometry at full strength without exposing the rest of the batch.
  const copies: Object3D[] = []
  if (entry.selection) {
    for (const root of entry.selection.roots) {
      const source = queryTargets([{ id: '', object: root }], {})[0]?.object
      if (!source || source === root) continue
      const copy = source.clone()
      copy.matrix.identity()
      copy.matrixAutoUpdate = false
      copy.traverse((child) => {
        child.raycast = () => {}
        child.userData = { ...child.userData, excludeSurfaceQuery: true }
      })
      root.add(copy)
      copies.push(copy)
    }
  }
  if (entry.selection?.surroundings)
    entry.visibility = foreground(entry.camera, entry.selection, entry.selection.surroundings)
  stack.add(entry)
  return () => {
    entry.visibility?.dispose()
    for (const copy of copies) copy.removeFromParent()
    stack.delete(entry)
    if (!stack.size && requests.get(scene) === stack) requests.delete(scene)
    for (const preview of entry.previews.values()) release(preview)
    // An in-progress draw still needs the old map to restore source materials.
    entry.previews = new Map()
    entry.blockers.clear()
    entry.targets.clear()
  }
}

function translucent(source: Material, opacity: number) {
  const material = source.clone()
  material.transparent = true
  material.depthWrite = false
  material.opacity = Math.min(source.opacity, opacity)
  // Keep alpha-tested cutouts (for example leaves) visible at lower opacity.
  if (source.opacity > 0) material.alphaTest *= material.opacity / source.opacity
  material.needsUpdate = true
  return material
}

const raycaster = new Raycaster(),
  ndc = new Vector2(),
  projected = new Vector3()
function obstructions(
  focus: FocusEntry,
  scene: Scene,
  found: Set<Mesh>,
  targets: Set<string>,
  point?: Vector3,
) {
  const { camera } = focus
  if (!point) return
  projected.copy(point).project(camera)
  if (
    !Number.isFinite(projected.lengthSq()) ||
    Math.abs(projected.x) > 1 ||
    Math.abs(projected.y) > 1 ||
    Math.abs(projected.z) > 1
  )
    return
  // Start on the near plane for both perspective and orthographic cameras.
  if (!('near' in camera) || typeof camera.near !== 'number') return
  raycaster.setFromCamera(ndc.set(projected.x, projected.y), camera)
  const ray = raycaster.ray
  const near = camera.near
  const forward = -projected.copy(ray.direction).transformDirection(camera.matrixWorldInverse).z
  if (forward <= 0) return
  ray.recast(near / forward)
  const distance = projected.copy(point).sub(ray.origin).dot(ray.direction)
  if (!(distance > 0.002)) return
  const add = (hit: FocusHit) => {
    if (!(hit.distance >= 0 && hit.distance <= distance)) return
    const mesh = hit.object as Mesh
    // Shallow seating of a fixing in its support is not a camera obstruction.
    if (distance - hit.distance < (focus.blockers.has(mesh) ? 0.002 : 0.004)) return
    // A material swap on a batch would dim every unrelated instance at once.
    if (
      !mesh.isMesh ||
      !mesh.visible ||
      !mesh.material ||
      hit.instanceId !== undefined ||
      'isBatchedMesh' in mesh ||
      'isInstancedMesh' in mesh
    )
      return
    const visible = mesh.layers.isEnabled(SCENE_LAYER)
    if (!visible) {
      if (!hit.targetId || !mesh.layers.isEnabled(BATCHED_LAYER)) return
      const holds = getSceneHiddenReasons(mesh)
      if (!holds.length || holds.some((h) => h !== 'batched' && h !== 'wall-batched')) return
    }
    for (let parent: Object3D | null = mesh; parent; parent = parent.parent) {
      if (!parent.visible) return
      if (parent === scene) {
        // Only the batch owner may expose a source draw. Keep requesting it
        // while obstructed, even after the batch owner has released the mesh.
        if (hit.targetId) targets.add(hit.targetId)
        if (visible) found.add(mesh)
        return
      }
    }
  }
  // Existing single-hit providers still work. A scene query also reports
  // intervening layers on the same ray, without changing what is selectable.
  const nearest = focus.cast(ray, distance, add)
  if (nearest) add(nearest)
}

function currentFocus(scene: Scene, camera: Camera) {
  let active: FocusEntry | undefined
  const stack = requests.get(scene)
  if (stack) for (const entry of stack) if (entry.camera === camera) active = entry
  return active
}

/** The preview materials are already restored when the next pointer event arrives. */
export function isViewFocusBlocker(object: Object3D, camera: Camera, ownerId?: string) {
  let root = object
  while (root.parent) root = root.parent
  const active = currentFocus(root as Scene, camera)
  if (!active?.passThrough) return false
  if (active.selection) {
    if (ownerId && !active.selection.ids.has(ownerId)) return true
    for (let parent: Object3D | null = object; parent; parent = parent.parent)
      if (active.selection.roots.has(parent)) return false
    return true
  }
  return active.blockers.has(object as Mesh)
}

type Surrounding = { id: string; object: Object3D; attachments?: Object3D[] }
type Obstacle = Surrounding & { box: Box3; source?: Object3D }
type Fade = { progress: number; alpha: number; copy?: Object3D; id?: string }

// The placement camera orbits fixed hosts. Probe the line of sight to a
// lattice inside each host instead of hiding everything whose projected
// rectangle overlaps it (which includes the ground in an elevated view).
function foreground(
  camera: Camera,
  selection: NonNullable<ViewFocus['selection']>,
  objects: readonly Surrounding[],
) {
  const subjects: Box3[] = []
  const candidates: Obstacle[] = []
  const protectedObjects = new Set<Object3D>()
  for (const root of selection.roots)
    for (let o: Object3D | null = root; o; o = o.parent) protectedObjects.add(o)
  for (const item of objects) {
    const { object, id } = item
    if (!object.visible || (!selection.ids.has(id) && protectedObjects.has(object))) continue
    const box = new Box3().setFromObject(object, selection.ids.has(id))
    const source = box.isEmpty() ? queryTargets([item], {})[0]?.object : undefined
    if (source && source !== object) box.setFromObject(source)
    if (box.isEmpty()) continue
    if (selection.ids.has(id)) subjects.push(box)
    else candidates.push({ ...item, box, source })
  }
  const view = new Matrix4(),
    projection = new Matrix4()
  const targets = new Set(selection.ids)
  const hidden = new Set<Object3D>()
  const fades = new Map<Object3D, Fade>()
  const copies = new Map<Object3D, Object3D>()
  const materials = new Map<Mesh, Preview>()
  const eye = new Vector3(),
    forward = new Vector3(),
    center = new Vector3()
  const candidate = new Vector3(),
    hit = new Vector3(),
    screen = new Vector3()
  const corridor = new Box3()
  const surface = createSurfaceQuery()
  const probes = Array.from({ length: 27 }, () => ({ ray: new Ray(), distance: 0 }))
  function hide(object: Object3D, item?: Obstacle) {
    hidden.add(object)
    if (item) targets.add(item.id)
    if (fades.has(object)) return
    const state: Fade = { progress: 1, alpha: 1, id: item?.id }
    // A batched plant has only a selection proxy. Its own copy bridges
    // the interval between leaving the batch and being fully hidden.
    if (item?.source && item.source !== object) {
      let copy = copies.get(object)
      if (!copy) {
        copy = item.source.clone()
        copy.matrix.identity()
        copy.matrixAutoUpdate = false
        copy.visible = false
        copy.traverse((child) => {
          child.raycast = () => {}
          child.userData = { ...child.userData, excludeSurfaceQuery: true }
        })
        copies.set(object, copy)
      }
      object.add(copy)
      state.copy = copy
    }
    fades.set(object, state)
  }
  function update() {
    camera.updateWorldMatrix(true, false)
    if (view.equals(camera.matrixWorldInverse) && projection.equals(camera.projectionMatrix)) return
    view.copy(camera.matrixWorldInverse)
    projection.copy(camera.projectionMatrix)
    hidden.clear()
    eye.setFromMatrixPosition(camera.matrixWorld)
    camera.getWorldDirection(forward)
    for (const box of subjects) {
      box.getCenter(center)
      let count = 0
      for (const x of [0.12, 0.5, 0.88])
        for (const y of [0.12, 0.5, 0.88])
          for (const z of [0.12, 0.5, 0.88]) {
            const point = screen
              .set(x, y, z)
              .multiply(candidate.subVectors(box.max, box.min))
              .add(box.min)
            const { ray } = probes[count]!
            const distance = candidate.subVectors(point, eye).dot(forward)
            if (distance <= 0) continue
            ray.origin.copy(eye)
            if ('isOrthographicCamera' in camera)
              ray.origin.copy(point).addScaledVector(forward, -distance)
            ray.direction.subVectors(point, ray.origin).normalize()
            const length = ray.origin.distanceTo(point)
            point.project(camera)
            if (Math.abs(point.x) > 1 || Math.abs(point.y) > 1 || Math.abs(point.z) > 1) continue
            probes[count++]!.distance = length
          }
      if (!count) continue
      const sight = corridor.copy(box)
      if ('isOrthographicCamera' in camera) {
        for (let i = 0; i < count; i++) sight.expandByPoint(probes[i]!.ray.origin)
      } else sight.expandByPoint(eye)
      for (const item of candidates) {
        const b = item.box
        if (!sight.intersectsBox(b)) continue
        if (hidden.has(item.object) || b.containsPoint(center)) continue
        if (eye.y >= box.min.y && b.max.y <= box.min.y + 0.005) continue
        // Keep the surrounding terrain and the host's supporting platform.
        if (
          b.min.x < box.min.x &&
          b.max.x > box.max.x &&
          b.min.z < box.min.z &&
          b.max.z > box.max.z &&
          b.min.y <= box.min.y
        )
          continue
        if (b.getCenter(candidate).sub(center).dot(forward) >= -0.001) continue
        for (let i = 0; i < count; i++) {
          const { ray, distance } = probes[i]!
          if (!ray.intersectBox(b, hit) || ray.origin.distanceTo(hit) >= distance - 0.002) continue
          // A single low fixture can span both sides of a path, with empty space between them.
          if (b.max.y < center.y && !surface(ray, [item], { far: distance - 0.002, batch: true }))
            continue
          hide(item.object, item)
          for (const child of item.attachments ?? []) if (!protectedObjects.has(child)) hide(child)
          break
        }
      }
    }
  }
  let previous = 0
  function draw<T>(render: () => T, invalidate?: () => void) {
    update()
    const now = performance.now()
    const step = Math.min(48, Math.max(0, now - previous)) / 250
    previous = now
    const restore: Object3D[] = []
    const originals = new Map<Mesh, Mesh['material']>()
    let moving = false
    try {
      for (const [object, state] of fades) {
        const out = hidden.has(object)
        const t = Math.min(1, Math.max(0, state.progress + (out ? -step : step)))
        if (state.progress !== t) moving = true
        state.progress = t
        state.alpha = t * t * (3 - 2 * t)
        if (!out && t === 1) {
          state.copy?.removeFromParent()
          if (state.id) targets.delete(state.id)
          fades.delete(object)
          moving = true
          continue
        }
        if (!object.visible) continue
        if (t === 0) {
          restore.push(object)
          object.visible = false
          continue
        }
        moving = true
        if (state.copy) state.copy.visible = true
        object.traverseVisible((child) => {
          const mesh = child as Mesh
          if (!mesh.material || originals.has(mesh) || !mesh.layers.isEnabled(SCENE_LAYER)) return
          const source = mesh.material
          let preview = materials.get(mesh)
          if (!preview || preview.source !== source) {
            if (preview) release(preview)
            const faded = Array.isArray(source)
              ? source.map((m) => translucent(m, 1))
              : translucent(source, 1)
            preview = { source, faded, opacity: 1 }
            materials.set(mesh, preview)
          }
          const set = (m: Material, original: Material) => {
            m.opacity = original.opacity * state.alpha
            m.alphaTest = original.alphaTest * state.alpha
          }
          if (Array.isArray(preview.faded))
            for (const [i, m] of preview.faded.entries()) set(m, (source as Material[])[i]!)
          else set(preview.faded, source as Material)
          originals.set(mesh, source)
          mesh.material = preview.faded
        })
      }
      if (moving) invalidate?.()
      return render()
    } finally {
      for (const [mesh, material] of originals) mesh.material = material
      for (const object of restore) object.visible = true
      for (const { copy } of fades.values()) if (copy) copy.visible = false
    }
  }
  function dispose() {
    for (const { copy } of fades.values()) copy?.removeFromParent()
    for (const preview of materials.values()) release(preview)
  }
  return { targets, fades, update, draw, dispose }
}

// The emitter field is built before the scene draw. It needs the same
// visibility as its host even when the bulb geometry no longer draws.
export function getViewFocusOpacity(scene: Scene, camera: Camera, object: Object3D) {
  const active = currentFocus(scene, camera)
  if (!active?.selection) return 1
  for (let o: Object3D | null = object; o; o = o.parent) {
    if (active.selection.roots.has(o)) return 1
    const fade = active.visibility?.fades.get(o)
    if (fade) return fade.alpha
  }
  return active.selection.isolate ? 0 : 1
}

export function hasForegroundFocus(scene: Scene, camera: Camera) {
  return !!currentFocus(scene, camera)?.visibility
}

const none: ReadonlySet<string> = new Set()

/** Previous presentation's blockers. Batch systems release these sources
 * like a hover, without touching selection, visibility or the shared draw. */
export function getViewFocusTargets(scene: Scene, camera: Camera): ReadonlySet<string> {
  const focus = currentFocus(scene, camera)
  // Let the normal batch owners release just the foreground instances.
  if (focus?.visibility) {
    focus.visibility.update()
    return focus.visibility.targets
  }
  return focus?.selection?.ids ?? focus?.targets ?? none
}

// A uniform ghost pass keeps emissive, solid and instanced materials subdued.
// The preview is a separate root so handles and newly placed lights stay usable.
const ghost = new MeshBasicMaterial({
  color: 0x93a5be,
  transparent: true,
  opacity: 0.038,
  depthWrite: false,
})
const noFootprint = new MeshBasicMaterial({ visible: false })
const masked = new WeakMap<Material, MeshBasicMaterial>()
function referenceMaterial(source: Material) {
  if (!source.visible || !source.colorWrite || source.opacity === 0) return source
  // Optical billboards exist only in their vertex shader. Drawing their
  // untransformed template would pile all the lamp quads up at the origin.
  if (source.transparent && !source.depthWrite && 'vertexNode' in source && source.vertexNode)
    return noFootprint
  const texture = source as MeshBasicMaterial
  if (!source.alphaTest && !texture.alphaMap) return ghost
  let cached = masked.get(source)
  if (!cached) {
    cached = new MeshBasicMaterial({
      color: ghost.color,
      transparent: true,
      opacity: 0.014,
      depthWrite: false,
      side: source.side,
      map: texture.map ?? null,
      alphaMap: texture.alphaMap ?? null,
      alphaTest: source.alphaTest * 0.014,
    })
    masked.set(source, cached)
    source.addEventListener('dispose', function release() {
      source.removeEventListener('dispose', release)
      cached?.dispose()
      masked.delete(source)
    })
  }
  return cached
}
// Cull geometry at submission time. Layer masks, unlike visibility, can omit
// a parent mesh while still drawing its selected child and the shared lights.
// Keep the light set stable so entering focus does not recompile all shaders.
function renderIsolated<T>(
  scene: Scene,
  roots: Set<Object3D>,
  ambientFloor: number,
  render: () => T,
) {
  const hidden: Object3D[] = []
  const masks: number[] = []
  let fill: AmbientLight | undefined
  let intensity = 0
  let color: AmbientLight['color'] | undefined
  function visit(obj: Object3D) {
    if (!obj.visible || roots.has(obj) || obj.userData.viewFocusShared) return
    if ('material' in obj && obj.layers.mask) {
      hidden.push(obj)
      masks.push(obj.layers.mask)
      obj.layers.mask = 0
    } else if (ambientFloor && !fill && (obj as AmbientLight).isAmbientLight) {
      fill = obj as AmbientLight
      intensity = fill.intensity
      // A night rig can have high gain but nearly black ground bounce.
      // Clamp incident RGB rather than the gain alone.
      color = fill.color.clone()
      fill.intensity = Math.max(intensity, ambientFloor)
      const channel = (c: number) => Math.max(ambientFloor, c * intensity) / fill!.intensity
      fill.color.setRGB(channel(color.r), channel(color.g), channel(color.b))
    }
    for (const child of obj.children) visit(child)
  }
  try {
    visit(scene)
    return render()
  } finally {
    for (let i = 0; i < hidden.length; i++) hidden[i]!.layers.mask = masks[i]!
    if (fill && color) {
      fill.intensity = intensity
      fill.color.copy(color)
    }
  }
}

function renderSelection<T>(scene: Scene, roots: Set<Object3D>, render: () => T) {
  const replaced = new Map<Mesh, Mesh['material']>()
  function visit(obj: Object3D) {
    if (!obj.visible || roots.has(obj)) return
    const mesh = obj as Mesh
    if (mesh.material && obj.layers.isEnabled(SCENE_LAYER)) {
      const source = mesh.material
      replaced.set(mesh, source)
      mesh.material = Array.isArray(source)
        ? source.map(referenceMaterial)
        : referenceMaterial(source)
    }
    for (const child of obj.children) visit(child)
  }
  try {
    visit(scene)
    return render()
  } finally {
    for (const [mesh, material] of replaced) mesh.material = material
  }
}

/** Scope the material change to a single presentation draw. Scene queries,
 * saves, thumbnails and exports keep the source material even on exceptions. */
export function renderWithViewFocus<T>(
  scene: Scene,
  camera: Camera,
  render: () => T,
  invalidate?: () => void,
): T {
  const active = currentFocus(scene, camera)
  if (!active) return render()
  if (active.visibility) return active.visibility.draw(render, invalidate)
  if (active.selection?.isolate)
    return renderIsolated(
      scene,
      active.selection.roots,
      active.selection.isolate.ambientFloor ?? 0,
      render,
    )
  if (active.selection) return renderSelection(scene, active.selection.roots, render)
  const blockers = new Set<Mesh>()
  const targets = new Set<string>()
  obstructions(active, scene, blockers, targets, active.point())
  const previous = active.targets
  if (targets.size !== previous.size || [...targets].some((id) => !previous.has(id))) {
    active.targets = targets
    // Demand-driven viewers need a second frame for the normal batch pass.
    invalidate?.()
  }
  active.blockers = blockers
  // Keep only the last visible combination for fast back-and-forth rotation.
  if (!blockers.size) return render()
  const previews = active.previews
  // Keep a similar amount of light through successive transparent surfaces.
  const opacity = 1 - 0.74 ** (1 / Math.min(4, blockers.size))
  for (const [mesh, preview] of previews) {
    if (!blockers.has(mesh) || mesh.material !== preview.source || opacity !== preview.opacity) {
      release(preview)
      previews.delete(mesh)
    }
  }
  for (const mesh of blockers) {
    if (previews.has(mesh)) continue
    const source = mesh.material
    const fade = (m: Material) => translucent(m, opacity)
    previews.set(mesh, {
      source,
      faded: Array.isArray(source) ? source.map(fade) : fade(source),
      opacity,
    })
  }
  try {
    for (const [mesh, preview] of previews) mesh.material = preview.faded
    return render()
  } finally {
    for (const [mesh, preview] of previews)
      if (mesh.material === preview.faded) mesh.material = preview.source
  }
}

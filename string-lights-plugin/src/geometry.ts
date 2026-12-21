import { wireRuns, cableMesh } from './lamps/cable'
import { clips } from './lamps/clip'
import { heads } from './appearance'
import type { Detail } from './lamps/library'
import {
  createSurfaceProximityQuery,
  registerInstanceSweep,
  lampSlot,
  type productProgram,
} from '@pascal-app/viewer'
import {
  Box3,
  BufferGeometry,
  Color,
  Euler,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Line3,
  Material,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  Quaternion,
  Vector3,
} from 'three'
import { attribute, normalView, positionViewDirection, vec3 } from 'three/tsl'
import { MeshStandardNodeMaterial } from 'three/webgpu'
import {
  appearanceKey,
  builtinBounds,
  builtins,
  type ModelShell,
  measuredModelBounds,
  type Part,
  partsBounds,
  rememberModelBounds,
  type SocketSnap,
} from './bulb-shape'
import { effectStrength } from './effects'
import { lampMatrix, lampSweep } from './lamp-envelope'
import { bulbColor, type LightLayout, makeLayout } from './layout'

export { lampMatrix } from './lamp-envelope'

import { type LightSettings, parseLightSettings, type Vec3 } from './schema'

type Batch = { mesh: InstancedMesh; emission: InstancedBufferAttribute | null }
const collisionBounds = new WeakMap<Object3D, { key: string; bounds: Box3 }>()

export function lampCollisionBounds(n: LightSettings, rendered?: Object3D): Box3 {
  const key = appearanceKey(n)
  let bounds: Box3 | undefined
  rendered?.traverse((object) => {
    const cached = collisionBounds.get(object)
    if (cached?.key === key) bounds = cached.bounds
  })
  if (bounds && !bounds.isEmpty()) return bounds.clone()
  const loaded = n.asset && !rendered ? measuredModelBounds(key) : undefined
  if (loaded && !loaded.isEmpty()) return loaded.clone()
  if (n.asset) throw new Error('请等待灯头模型加载后再贴合或缠绕，以检查实际灯头大小。')
  return builtinBounds(n).clone()
}
export type LightGeometry = {
  setDetail: (tier: Detail) => void
  group: Group
  layout: LightLayout
  updateLighting: (
    settings: LightSettings,
    time: number,
    effectTime: number,
    instant?: boolean,
  ) => void
  animate: (time: number, effectTime?: number, deterministic?: boolean, intensity?: number) => void
  colors: () => string[]
  transitionColors: (from: string[], time: number) => void
  isTransitioning: () => boolean
  dispose: () => void
}

function importedParts(n: LightSettings, root: Object3D) {
  const shells: ModelShell[] = []
  const asset = n.asset!,
    result: Part[] = []
  root.updateWorldMatrix(true, true)
  const correction = new Matrix4().compose(
    new Vector3(...asset.offset),
    new Quaternion().setFromEuler(new Euler(...asset.rotation)),
    new Vector3(...asset.scale),
  )
  const connection = new Matrix4().makeTranslation(...(asset.connection.map((v) => -v) as Vec3))
  const scale = new Matrix4().makeScale(n.modelScale, n.modelScale, n.modelScale)
  const base = scale.multiply(connection).multiply(correction)
  function addMesh(mesh: Mesh, transform: Matrix4) {
    const sources = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
    for (let slot = 0; slot < sources.length; slot++) {
      const source = sources[slot]!,
        geometry = mesh.geometry.clone()
      if (sources.length > 1) {
        const indices: number[] = []
        for (const group of geometry.groups)
          if (group.materialIndex === slot) {
            for (let i = group.start; i < group.start + group.count; i++)
              indices.push(geometry.index ? geometry.index.getX(i) : i)
          }
        if (!indices.length) {
          geometry.dispose()
          continue
        }
        geometry.setIndex(indices)
        geometry.clearGroups()
      }
      geometry.applyMatrix4(transform)
      const material = new MeshStandardNodeMaterial()
      const standard = source as MeshStandardMaterial
      material.color.copy(standard.color ?? new Color('white'))
      material.map = standard.map ?? null
      material.normalMap = standard.normalMap ?? null
      material.roughness = standard.roughness ?? 0.7
      material.metalness = standard.metalness ?? 0
      material.transparent = source.transparent
      material.opacity = source.opacity
      material.depthWrite = source.depthWrite && !source.transparent
      material.side = source.side
      material.alphaTest = source.alphaTest
      const emission =
        asset.emissionMaterials.includes(source.name) || asset.emissionMaterials.includes(mesh.name)
      if (!emission && standard.emissive) {
        material.emissive.copy(standard.emissive)
        material.emissiveIntensity = standard.emissiveIntensity ?? 1
        material.emissiveMap = standard.emissiveMap ?? null
      }
      result.push({ geometry, material, emission })
    }
    shells.push({ geometry: mesh.geometry, transform })
  }
  root.traverseVisible((object) => {
    const mesh = object as Mesh
    if (!mesh.isMesh || !mesh.geometry) return
    const transform = base.clone().multiply(mesh.matrixWorld)
    if ((mesh as InstancedMesh).isInstancedMesh) {
      const instances = mesh as InstancedMesh
      const matrix = new Matrix4()
      for (let i = 0; i < instances.count; i++) {
        instances.getMatrixAt(i, matrix)
        addMesh(mesh, transform.clone().multiply(matrix))
      }
    } else addMesh(mesh, transform)
  })
  const bounds = partsBounds(result)
  if (!bounds.isEmpty()) {
    // A hand-calibrated socket inside the body can be intentional. Only
    // offer a repair for a visible external gap. Reuse the transformed parts
    // and the viewer's nearest-surface query, not a point on the box.
    let snap: SocketSnap | undefined
    const pivot = new Vector3()
    if (bounds.distanceToPoint(pivot) > 1e-6) {
      const targets = result.map(({ geometry, material }) => ({
        id: asset.id,
        object: new Mesh(geometry, material),
      }))
      const hit = createSurfaceProximityQuery()(
        new Line3(pivot, pivot),
        bounds.getCenter(new Vector3()).length() + bounds.getSize(new Vector3()).length(),
        targets,
      )
      if (hit)
        snap = {
          distance: hit.distance,
          connection: new Vector3(...asset.connection)
            .addScaledVector(new Vector3(...hit.point), 1 / n.modelScale)
            .toArray(),
        }
    }
    rememberModelBounds(appearanceKey(n), bounds, shells, snap)
  }
  return { parts: result, bounds }
}

// A typed calibration can commit before its preview reaches a render frame.
// Measure the mounted source with the same transforms as the GPU instances.
export function calibratedLampBounds(
  n: LightSettings,
  mounted: { src: string; root: Object3D } | undefined,
  rendered?: Object3D,
) {
  if (!mounted || mounted.src !== n.asset?.src) return lampCollisionBounds(n, rendered)
  const key = appearanceKey(n)
  let box = measuredModelBounds(key)
  if (!box) {
    const imported = importedParts(n, mounted.root)
    box = imported.bounds
    for (const part of imported.parts) {
      part.geometry.dispose()
      part.material.dispose()
    }
  }
  if (box.isEmpty()) throw new Error('灯头模型没有可见网格，请选择其他模型。')
  return box.clone()
}

// Light output changes do not move bulbs or rebuild meshes.
// Geometry, model, cable and attachment edits still take the rebuild path.
// The renderer and command path must agree on which edits can reuse a layout.
const lightingFields = new Set<string>([
  'savedPalette',
  'savedBrightness',
  'savedColor',
  'colors',
  'colorRule',
  'blockSize',
  'brightness',
  'reachScale',
  'effect',
  'effectSpeed',
  'playbackRate',
  'blinkShare',
  'followSun',
] satisfies (keyof LightSettings)[])

export function isLightingOnly(patch: Partial<LightSettings>) {
  const keys = Object.keys(patch)
  return keys.length > 0 && keys.every((key) => lightingFields.has(key))
}

export function geometryKey(n: LightSettings) {
  const shape: Partial<LightSettings> = { ...n }
  for (const key of lightingFields) delete shape[key as keyof LightSettings]
  return JSON.stringify(shape)
}

export function buildLightGeometry(
  n: LightSettings,
  model?: Object3D,
  program?: ReturnType<typeof productProgram>,
  initialDetail: Detail = 2,
): LightGeometry {
  const id = 'id' in n ? String(n.id) : String(n.seed)
  n = { ...n, ...parseLightSettings(n) }
  const imported = model && n.asset ? importedParts(n, model) : undefined
  const layout = makeLayout(n),
    group = new Group(),
    batches: Batch[] = []
  const geometries = new Set<BufferGeometry>(),
    materials = new Set<Material>()
  const own = (geometry: BufferGeometry, material: Material) => {
    geometries.add(geometry)
    materials.add(material)
  }
  let level = initialDetail
  let cable: Mesh | undefined
  const runs = wireRuns(layout)
  if (n.mode !== 'scatter' && n.cableVisible && layout.runs.length) {
    const clear = n.jacket === 'clear'
    const m = new MeshStandardNodeMaterial({
      color: n.cableColor,
      roughness: clear ? 0.18 : 0.4,
      transparent: clear,
      opacity: clear ? 0.56 : 1,
      depthWrite: !clear,
    })
    const rim = normalView.dot(positionViewDirection).abs().oneMinus().max(0)
    m.emissiveNode = vec3(0.028, 0.031, 0.035).mul(rim.pow(3))
    const g = cableMesh(n, runs, level === 2)
    own(g, m)
    cable = new Mesh(g, m)
    cable.name = 'cable'
    group.add(cable)
  }
  if (n.fixture === 'clip' && !n.asset)
    for (const mesh of clips(layout, n.cableColor)) {
      own(mesh.geometry, mesh.material)
      group.add(mesh)
    }
  // An empty path or a curtain below floor clearance has no instance data.
  // WebGPU cannot bind a zero-byte instance buffer.
  const parts = imported?.parts ?? (layout.bulbs.length ? builtins(n, level) : [])
  if (parts.length && (!n.asset || model)) {
    const key = appearanceKey(n)
    collisionBounds.set(group, { key, bounds: imported?.bounds ?? builtinBounds(n) })
  }
  const slots = new InstancedBufferAttribute(
    Float32Array.from(layout.bulbs, (bulb, i) => lampSlot(id, i, bulb.station)),
    1,
  )
  const swing = lampSweep(n, layout.bulbs, 'independent')
  const emissionBuffer = new InstancedBufferAttribute(new Float32Array(layout.bulbs.length * 3), 3)
  let hasEmission = false
  for (const part of parts) {
    own(part.geometry, part.material)
    if (!layout.bulbs.length) continue
    const mesh = new InstancedMesh(part.geometry, part.material, layout.bulbs.length)
    mesh.name = part.geometry.name
    if (part.emission && !imported) mesh.userData.emitterOffset = heads[n.bulbHead].emitter
    let emission: InstancedBufferAttribute | null = null
    if (part.emission) {
      // All glowing parts of a product share one upload and one physical source.
      if (!hasEmission) emission = emissionBuffer
      hasEmission = true
      part.geometry.setAttribute('lightEmission', emissionBuffer)
      part.geometry.setAttribute('lampSlot', slots)
      const emissionNode = attribute<'vec3'>('lightEmission', 'vec3')
      const radiance = program ? emissionNode.mul(program.multiplier) : emissionNode
      const material = part.material as MeshStandardNodeMaterial
      if (!imported && (material.name === 'glass' || material.name === 'filament')) {
        const rim = normalView.dot(positionViewDirection).abs().oneMinus()
        if (material.transparent) {
          const strip = normalView.x
            .add(0.61)
            .mul(22)
            .abs()
            .pow(2)
            .negate()
            .exp()
            .mul(normalView.y.abs().oneMinus().max(0).pow(3))
          material.opacityNode = rim
            .pow(1.7)
            .mul(0.48)
            .add(0.1)
            .add(strip.mul(0.42))
            .clamp(0.08, 0.94)
          material.emissiveNode = radiance.mul(rim.pow(5).mul(0.7).add(0.22)).add(strip.mul(0.8))
        } else material.emissiveNode = radiance.mul(6.2)
      } else if (imported) material.emissiveNode = radiance
      else {
        const rim = normalView.dot(positionViewDirection).abs().oneMinus().max(0)
        const glint = normalView.x.add(0.42).mul(8).abs().pow(2).negate().exp()
        const faceted = material.name === 'facet' || material.name === 'prism'
        material.emissiveNode = faceted
          ? radiance.mul(rim.pow(2).mul(1.34).add(glint.mul(0.88)).add(0.12)).add(glint.mul(0.19))
          : radiance.mul(rim.mul(-0.45).add(material.name === 'frost' ? 0.76 : 1.35))
      }
    }
    layout.bulbs.forEach((bulb, i) => {
      mesh.setMatrixAt(i, lampMatrix(n, bulb, 0))
      if (part.emission) mesh.setColorAt(i, new Color(bulb.color))
    })
    if (swing) registerInstanceSweep(mesh, swing)
    else mesh.computeBoundingSphere()
    group.add(mesh)
    batches.push({ mesh, emission })
  }
  const matrix = new Matrix4(),
    color = new Color()
  const targets = layout.bulbs.map((b) => new Color(b.color))
  const currentColors = targets.map((c) => c.clone())
  let colorStart: Color[] | null = null
  let colorStartTime = 0
  let colorDuration = 0.35
  const timedEffect = { effect: n.effect, effectSpeed: 1, blinkShare: n.blinkShare, seed: n.seed }
  const animate = (
    time: number,
    effectTime?: number,
    deterministic = false,
    intensity = n.brightness,
  ) => {
    const changingColor = deterministic || colorStart !== null
    if (deterministic)
      currentColors.forEach((color, i) => {
        color.copy(targets[i]!)
      })
    if (colorStart && !deterministic) {
      const progress =
        colorDuration === 0 ? 1 : Math.max(0, Math.min(1, (time - colorStartTime) / colorDuration))
      const eased = progress * progress * (3 - 2 * progress)
      currentColors.forEach((c, i) => {
        c.copy(colorStart![i]!).lerp(targets[i]!, eased)
      })
      if (progress >= 1) colorStart = null
    }
    for (const batch of batches) {
      if (!n.sway && !batch.emission && !(changingColor && batch.mesh.instanceColor)) continue
      let emitted = false
      layout.bulbs.forEach((bulb, i) => {
        if (n.sway) batch.mesh.setMatrixAt(i, lampMatrix(n, bulb, time, matrix))
        if (changingColor && batch.mesh.instanceColor) batch.mesh.setColorAt(i, currentColors[i]!)
        if (batch.emission) {
          color
            .copy(currentColors[i]!)
            .multiplyScalar(
              intensity *
                effectStrength(
                  effectTime === undefined ? n : timedEffect,
                  bulb.station,
                  bulb.phase,
                  effectTime ?? time,
                ),
            )
          const r = Math.fround(color.r),
            g = Math.fround(color.g),
            b = Math.fround(color.b)
          if (
            batch.emission.getX(i) !== r ||
            batch.emission.getY(i) !== g ||
            batch.emission.getZ(i) !== b
          ) {
            emitted = true
            batch.emission.setXYZ(i, r, g, b)
          }
        }
      })
      if (n.sway) batch.mesh.instanceMatrix.needsUpdate = true
      if (batch.emission && emitted) batch.emission.needsUpdate = true
      if (changingColor && batch.mesh.instanceColor) batch.mesh.instanceColor.needsUpdate = true
    }
  }
  // WebGPU releases every bound attribute when disposing a geometry. All detail
  // levels share the same live instance buffers, so retire them together.
  const detailMeshes = new Map<Detail, Map<Mesh, BufferGeometry>>([
    [level, new Map(batches.map(({ mesh }) => [mesh, mesh.geometry]))],
  ])
  const cables = new Map<boolean, BufferGeometry>()
  if (cable) cables.set(level === 2, cable.geometry)
  animate(0)
  return {
    group,
    setDetail(tier) {
      if (tier === level || imported) return
      if (cable) {
        const full = tier === 2
        if (!cables.has(full)) {
          const g = cableMesh(n, runs, full)
          geometries.add(g)
          cables.set(full, g)
        }
        cable.geometry = cables.get(full)!
      }
      let meshes = detailMeshes.get(tier)
      if (!meshes) {
        meshes = new Map()
        if (batches.length)
          for (const { geometry, material } of builtins(n, tier)) {
            const b = batches.find((b) => b.mesh.name === geometry.name)
            if (b) {
              if (b.mesh.geometry.hasAttribute('lightEmission')) {
                geometry.setAttribute('lightEmission', emissionBuffer)
                geometry.setAttribute('lampSlot', slots)
              }
              geometries.add(geometry)
              meshes.set(b.mesh, geometry)
            } else geometry.dispose()
            material.dispose()
          }
        detailMeshes.set(tier, meshes)
      }
      for (const [mesh, geometry] of meshes) mesh.geometry = geometry
      level = tier
    },
    layout,
    animate,
    updateLighting(settings, time, effectTime, instant = false) {
      const {
        colors,
        colorRule,
        blockSize,
        brightness,
        effect,
        effectSpeed,
        playbackRate,
        blinkShare,
      } = settings
      const paletteChanged =
        n.colors.join() !== colors.join() || n.colorRule !== colorRule || n.blockSize !== blockSize
      n = {
        ...n,
        colors,
        colorRule,
        blockSize,
        brightness,
        effect,
        effectSpeed,
        playbackRate,
        blinkShare,
      }
      timedEffect.effect = effect
      timedEffect.blinkShare = blinkShare
      if (paletteChanged) {
        colorStart = currentColors.map((c) => c.clone())
        colorDuration = instant ? 0 : 0.78
        colorStartTime = time
        layout.bulbs.forEach((bulb, i) => {
          bulb.color = bulbColor(n, bulb.station, layout.requested)
          targets[i]!.set(bulb.color)
        })
      }
      animate(time, effectTime)
    },
    colors: () => currentColors.map((c) => `#${c.getHexString()}`),
    transitionColors: (from, time) => {
      if (from.length !== targets.length || from.every((c, i) => c === layout.bulbs[i]!.color))
        return
      colorStart = from.map((c) => new Color(c))
      colorDuration = 0.35
      colorStartTime = time
    },
    isTransitioning: () => colorStart !== null,
    dispose: () => {
      collisionBounds.delete(group)
      for (const g of geometries) g.dispose()
      for (const m of materials) m.dispose()
      group.traverse((o) => {
        if (o instanceof InstancedMesh) o.dispose()
      })
    },
  }
}

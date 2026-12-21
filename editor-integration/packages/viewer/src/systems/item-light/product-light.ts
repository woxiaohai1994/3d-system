import { type AnyNodeId, sceneRegistry, useScene } from '@pascal-app/core'
import {
  type Camera,
  Data3DTexture,
  Light,
  LinearFilter,
  type Matrix4,
  type Scene,
  Vector3,
} from 'three'
import {
  cameraViewMatrix,
  diffuseColor,
  Fn,
  float,
  If,
  int,
  ivec2,
  Loop,
  normalView,
  normalWorld,
  positionViewDirection,
  positionWorld,
  renderGroup,
  roughness,
  smoothstep,
  texture3D,
  uniform,
  vec3,
  vec4,
} from 'three/tsl'
import { AnalyticLightNode, type Node, type NodeBuilder, PhysicalLightingModel } from 'three/webgpu'
import { getSceneLook } from '../../lib/scene-look'
import { getViewFocusOpacity } from '../../lib/view-focus'
import useViewer from '../../store/use-viewer'
import type { Emitters } from './emitters'
import { table, textureWidth } from './light-table'
import { type Barrier, buildProductGrid } from './product-grid'
import { createProductOptics } from './product-optics'
import { type ProductProgram, productProgram, steadySlot } from './product-program'

type Grid = ReturnType<typeof buildProductGrid>
export class ProductLight extends Light {
  readonly origin = uniform(new Vector3()).setGroup(renderGroup)
  readonly dimensions = uniform(new Vector3()).setGroup(renderGroup)
  readonly pitch = uniform(1).setGroup(renderGroup)
  readonly gain = uniform(1).setGroup(renderGroup)
  readonly index = table()
  readonly positions = table()
  readonly flux = table()
  readonly beams = table()
  readonly spill = texture3D(new Data3DTexture())
  optics?: ReturnType<typeof createProductOptics>
  stats!: FieldStats
  program!: ProductProgram
  configure(
    program: ProductProgram,
    grid: Grid,
    positions: Float32Array,
    diameters: Float32Array,
    stats: FieldStats,
  ) {
    this.program = program
    this.name = 'Product light field'
    this.stats = stats
    this.origin.value.copy(grid.min)
    this.dimensions.value.copy(grid.size).multiplyScalar(2)
    this.pitch.value = grid.nearPitch
    this.index.upload(grid.indices)
    this.positions.upload(positions)
    this.beams.upload(grid.beams!)
    // Only the billboard buffer needs a new instance count when the tables still fit.
    if (this.optics && stats.count === diameters.length) this.optics.update(diameters)
    else {
      this.optics?.dispose()
      this.optics = createProductOptics(this, diameters)
    }
    const old = this.spill.value as Data3DTexture
    if (
      old.image.data &&
      old.image.width === grid.size.x &&
      old.image.height === grid.size.y &&
      old.image.depth === grid.size.z
    ) {
      old.image.data = grid.diffuse
      old.needsUpdate = true
      return
    }
    old.dispose()
    const map = new Data3DTexture(grid.diffuse, grid.size.x, grid.size.y, grid.size.z)
    map.minFilter = map.magFilter = LinearFilter
    map.needsUpdate = true
    this.spill.value = map
  }
  override dispose() {
    this.optics?.dispose()
    this.index.dispose()
    this.positions.dispose()
    this.flux.dispose()
    this.beams.dispose()
    this.spill.value.dispose()
  }
}

// Squared distance where the existing direct-light falloff reaches exactly zero.
const directLimit = 0.19

export class ProductLightNode extends AnalyticLightNode<ProductLight> {
  override setup(builder: NodeBuilder) {
    const light = this.light!
    const { origin, dimensions, pitch, gain } = light
    const { directDiffuse, directSpecular } = builder.getContext().reflectedLight as {
      directDiffuse: Node<'vec3'>
      directSpecular: Node<'vec3'>
    }
    const gloss =
      builder.getContext().lightingModel instanceof PhysicalLightingModel
        ? roughness.oneMinus().clamp()
        : float(0.12)
    const read = (map: typeof light.index.node, id: Node<'int'>) =>
      map.load(ivec2(id.mod(int(textureWidth)), id.div(int(textureWidth))))
    directDiffuse.toStack()
    directSpecular.toStack()
    Fn(() => {
      const q = positionWorld.sub(origin).div(pitch).toVar()
      const cell = q.floor().toVar()
      const inside = cell.x
        .min(cell.y)
        .min(cell.z)
        .greaterThanEqual(0)
        .and(cell.x.lessThan(dimensions.x))
        .and(cell.y.lessThan(dimensions.y))
        .and(cell.z.lessThan(dimensions.z))
      If(inside.and(gain.greaterThan(0)), () => {
        const key = int(cell.x.add(dimensions.x.mul(cell.y.add(dimensions.y.mul(cell.z)))))
        const ids = read(light.index.node, key).toVar()
        const incoming = texture3D(
          light.spill.value,
          q.add(normalWorld.mul(0.08).div(pitch)).div(dimensions),
          float(0),
        )
          .rgb.mul(2.1)
          .toVar()
        const spec = vec3(0).toVar()
        Loop<'int'>({ start: 0, end: 4, type: 'int', condition: '<' }, ({ i }) => {
          const id = int(ids.element(i) as Node<'float'>)
            .sub(int(1))
            .toVar()
          If(id.greaterThanEqual(0), () => {
            const source = read(light.positions.node, id).toVar()
            const ray = source.xyz.sub(positionWorld).toVar()
            const d2 = ray.dot(ray).toVar()
            If(d2.lessThan(directLimit), () => {
              const dir = cameraViewMatrix
                .mul(vec4(ray.div(d2.add(0.000001).sqrt()), 0))
                .xyz.toVar()
              const ndl = normalView.dot(dir).max(0)
              const color = read(light.flux.node, id).toVar()
              const level = light.program.node.load(ivec2(int(color.w), 0)).x
              const beam = read(light.beams.node, id).toVar()
              const cos = ray.negate().dot(beam.xyz).div(d2.add(0.000001).sqrt())
              const aperture = beam.w
                .lessThan(0)
                .select(float(1), smoothstep(beam.w, beam.w.mul(0.61).add(0.39), cos))
              const w = source.w
                .mul(aperture)
                .mul(level)
                .mul(smoothstep(0.024, directLimit, d2).oneMinus())
                .div(d2.add(0.0017).add(source.w.mul(0.07)))
              const energy = color.rgb.mul(w).toVar()
              incoming.addAssign(energy.mul(ndl.mul(1.06).add(0.085)))
              const halfDir = dir.add(positionViewDirection).normalize()
              spec.addAssign(energy.mul(normalView.dot(halfDir).max(0).pow(24)).mul(ndl))
            })
          })
        })
        // Compress the sum before applying albedo. A dense row of bulbs
        // must keep the wall texture and hue beneath the highlights.
        const scale = gain.div(incoming.r.max(incoming.g).max(incoming.b).mul(1.82).add(1))
        directDiffuse.addAssign(diffuseColor.rgb.mul(incoming).mul(scale))
        directSpecular.addAssign(spec.mul(gloss).mul(0.18).mul(scale))
      })
    }, 'void')()
    return undefined
  }
}

function barriers() {
  const walls: Barrier[] = []
  const nodes = useScene.getState().nodes
  for (const id of sceneRegistry.byType.wall ?? []) {
    const node = nodes[id as AnyNodeId],
      mesh = sceneRegistry.nodes.get(id)
    if (!mesh?.visible || node?.type !== 'wall' || node.visible === false) continue
    mesh.updateWorldMatrix(true, false)
    const m = mesh.matrixWorld.elements
    walls.push({
      x: Math.fround(m[12]!),
      y: Math.fround(m[13]!),
      z: Math.fround(m[14]!),
      nx: Math.fround(m[8]!),
      nz: Math.fround(m[10]!),
      height: node.height ?? 2.7,
      width: Math.hypot(node.end[0] - node.start[0], node.end[1] - node.start[1]),
    })
  }
  return walls
}
type FieldStats = {
  rebuilds: number
  fluxUploads: number
  spillUploads: number
  programUploads: number
  count: number
  cells: number
  links: number
}
type Run = {
  source: Emitters
  matrix: Matrix4
  pose: number
  color: number
  opacity: number
  warm?: boolean
  cutoff: number
}

// React can re-register a strand when a support or its metadata changes.
// Stable strand order keeps phase, colour and position tables aligned.
function sameLayout(a: Emitters, b: Emitters) {
  if (
    a.id !== b.id ||
    a.beam?.direction !== b.beam?.direction ||
    !!a.beam !== !!b.beam ||
    a.radius !== b.radius ||
    a.intensity !== b.intensity ||
    a.reach !== b.reach ||
    a.down !== b.down ||
    !!a.slots !== !!b.slots ||
    a.centers.count !== b.centers.count
  )
    return false
  const x = a.centers.array,
    y = b.centers.array
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return false
  return true
}

// Level transitions can alternate between 3.1 and 3.1000000000000005.
// Rebuild only for transforms representable in the GPU position table.
function samePose(a: Matrix4, b: Matrix4) {
  for (let i = 0; i < 16; i++)
    if (Math.fround(a.elements[i]!) !== Math.fround(b.elements[i]!)) return false
  return true
}
export function productField() {
  let last: Run[] = [],
    walls: Barrier[] = []
  let grid: Grid | undefined, light: ProductLight | undefined
  let revision = -1,
    previousProgram = -1,
    dirty = true,
    basisDirty = true
  let clay = false
  let rgb = new Float32Array(0)
  const p = new Vector3(),
    axis = new Vector3()
  const stats: FieldStats = {
    rebuilds: 0,
    fluxUploads: 0,
    spillUploads: 0,
    programUploads: 0,
    count: 0,
    cells: 0,
    links: 0,
  }
  const clearLayout = () => {
    grid = undefined
    last = []
    rgb = new Float32Array(0)
    walls = []
    stats.count = stats.cells = stats.links = 0
  }
  const dispose = () => {
    light?.removeFromParent()
    light?.dispose()
    light = undefined
    clearLayout()
  }
  function mute() {
    if (!light || !stats.count) return
    // A display toggle unregisters the sources temporarily. Keep the GPU
    // bindings, but drop mesh references and re-evaluate the layout on return.
    light.gain.value = 0
    light.optics?.set(0, 0, 0)
    clearLayout()
  }
  function sync(scene: Scene, sources: Emitters[], dusk: number, hdr: boolean, camera?: Camera) {
    if (!sources.length) {
      if (light) dispose()
      return
    }
    const program = productProgram(scene),
      look = getSceneLook()
    let moved = sources.length !== last.length,
      beamChanged = false,
      changed = false,
      count = 0
    sources.sort((a, b) => (a.id ?? a.mesh.uuid).localeCompare(b.id ?? b.mesh.uuid))
    for (let i = 0; i < sources.length; i++) {
      const source = sources[i]!,
        prev = last[i]
      count += source.centers.count
      if (prev && prev.cutoff !== (source.beam?.cosine ?? -1)) beamChanged = true
      if (!prev || !samePose(prev.matrix, source.mesh.matrixWorld)) moved = true
      else if (prev.source !== source) {
        if (!sameLayout(prev.source, source)) moved = true
        else {
          prev.source = source
          prev.color = -1
          prev.pose = source.centers.version
        }
      } else if (prev.pose !== source.centers.version) moved = true
      if (prev) {
        const opacity = camera ? getViewFocusOpacity(scene, camera, source.mesh) : 1
        if (prev.opacity !== opacity) {
          prev.opacity = opacity
          prev.color = -1
        }
      }
      if (prev?.color !== source.power.version || prev.warm !== source.warm) changed = true
    }
    const nextWalls = barriers()
    if (
      !moved &&
      (walls.length !== nextWalls.length ||
        nextWalls.some((a, i) => {
          const b = walls[i]!
          return (
            a.x !== b.x ||
            a.y !== b.y ||
            a.z !== b.z ||
            a.nx !== b.nx ||
            a.nz !== b.nz ||
            a.width !== b.width ||
            a.height !== b.height
          )
        }))
    )
      moved = true
    if (moved || !grid || !light) {
      if (count > 8_388_608) throw new RangeError('灯位超出当前光照纹理容量')
      const diameters = new Float32Array(count),
        positions = new Float32Array(count * 4),
        ranges = new Float32Array(count),
        beams = new Float32Array(count * 4),
        strands = new Uint8Array(count),
        down = new Uint8Array(count)
      let k = 0
      last = sources.map((source) => {
        const { centers, mesh, beam } = source
        const cutoff = beam?.cosine ?? -1
        if (beam?.direction) axis.copy(beam.direction)
        else axis.set(0, -1, 0)
        axis.transformDirection(mesh.matrixWorld)
        for (let i = 0; i < centers.count; i++, k++) {
          p.fromBufferAttribute(centers, i)
            .applyMatrix4(mesh.matrixWorld)
            .toArray(positions, k * 4)
          positions[k * 4 + 3] = source.intensity
          diameters[k] = source.radius * 2
          ranges[k] = source.reach > 0 ? source.reach : 8
          strands[k] = source.slots ? 1 : 0
          down[k] = source.down ? 1 : 0
          axis.toArray(beams, k * 4)
          beams[k * 4 + 3] = cutoff
        }
        return {
          source,
          matrix: mesh.matrixWorld.clone(),
          pose: centers.version,
          cutoff,
          color: -1,
          opacity: camera ? getViewFocusOpacity(scene, camera, mesh) : 1,
        }
      })
      walls = nextWalls
      grid = buildProductGrid({ positions, ranges, down, strands, beams }, walls)
      rgb = new Float32Array(count * 4)
      // Existing WebGPU bindings must never outlive their textures. Keep the
      // light across count changes only while all backing textures can stay.
      const sameSize =
        light &&
        light.dimensions.value.x === 2 * grid.size.x &&
        light.dimensions.value.y === 2 * grid.size.y &&
        light.dimensions.value.z === 2 * grid.size.z &&
        count <= light.positions.capacity
      if (!light || !sameSize) {
        light?.removeFromParent()
        light?.dispose()
        light = new ProductLight()
        scene.add(light)
      }
      light.configure(program, grid, positions, diameters, stats)
      stats.count = count
      stats.rebuilds++
      stats.cells = grid.used
      stats.links = grid.links
      beamChanged = false
      changed = true
    }
    if (!light) return
    if (beamChanged) {
      let offset = 0
      for (const run of last) {
        run.cutoff = run.source.beam?.cosine ?? -1
        for (let i = 0; i < run.source.centers.count; i++)
          grid.beams![4 * offset++ + 3] = run.cutoff
      }
      grid.updateBeams()
      light.beams.upload(grid.beams!)
      dirty = basisDirty = true
    }
    if (changed) {
      let k = 0
      for (const run of last) {
        const { power, slots, warm } = run.source
        if (run.color !== power.version || run.warm !== warm) {
          run.warm = warm
          run.color = power.version
          for (let i = 0; i < power.count; i++) {
            const j = k + i * 4
            rgb[j] = power.getX(i) * run.opacity
            rgb[j + 1] = (run.warm ? power.getX(i) * 0.412 : power.getY(i)) * run.opacity
            rgb[j + 2] = (run.warm ? power.getX(i) * 0.062 : power.getZ(i)) * run.opacity
            rgb[j + 3] = slots?.[i] ?? steadySlot
          }
        }
        k += power.count * 4
      }
      light.flux.upload(rgb)
      stats.fluxUploads++
      basisDirty = true
      dirty = true
    }
    if (previousProgram !== program.revision) {
      previousProgram = program.revision
      stats.programUploads++
    }
    light.optics!.set(look.glow === 2 && !hdr ? 1 : look.glow, look.halo, dusk)
    const enabled = look.spill > 0
    light.gain.value = enabled ? look.spill * (0.81 + 1.54 * dusk) : 0
    if (!enabled) {
      revision = -1
      return changed || beamChanged ? light : undefined
    }
    const viewer = useViewer.getState()
    const nextClay = !viewer.textures && !viewer.depthMode
    if (clay !== nextClay) {
      clay = nextClay
      dirty = basisDirty = true
    }
    if (dirty || revision !== program.revision) {
      const independent = look.effect === 'twinkle' || look.effect === 'original'
      if (!independent && basisDirty) {
        grid.bake(rgb, clay)
        basisDirty = false
      }
      grid.shade(rgb, program.levels, independent, clay)
      dirty = false
      revision = program.revision
      light.spill.value.needsUpdate = true
      stats.spillUploads++
      return light
    }
  }
  return { sync, mute, dispose, stats }
}

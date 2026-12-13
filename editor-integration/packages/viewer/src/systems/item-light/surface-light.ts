import { DataTexture, FloatType, Light, RedFormat, RGBAFormat, Vector3 } from 'three'
import { AnalyticLightNode, type Node, type NodeBuilder } from 'three/webgpu'
import {
  cameraViewMatrix,
  float,
  Fn,
  If,
  int,
  ivec2,
  Loop,
  positionWorld,
  renderGroup,
  smoothstep,
  texture,
  uniform,
  vec4,
} from 'three/tsl'
import { buildLightGrid, stride, textureWidth } from './light-grid'

function table(channels: 1 | 4) {
  let data = new Float32Array(textureWidth * channels)
  const make = () => {
    const map = new DataTexture(
      data,
      textureWidth,
      data.length / (textureWidth * channels),
      channels === 1 ? RedFormat : RGBAFormat,
      FloatType,
    )
    map.needsUpdate = true
    return map
  }
  const node = texture(make())
  return {
    node,
    upload(values: Float32Array) {
      if (values.length > data.length) {
        node.value.dispose()
        data = new Float32Array(2 ** Math.ceil(Math.log2(values.length)))
        node.value = make()
      }
      data.set(values)
      node.value.needsUpdate = true
    },
    dispose() {
      node.value.dispose()
    },
  }
}

export class SurfaceLight extends Light {
  readonly origin = uniform(new Vector3()).setGroup(renderGroup)
  readonly dimensions = uniform(new Vector3()).setGroup(renderGroup)
  readonly globalCount = uniform(0).setGroup(renderGroup)
  readonly pitch = uniform(1).setGroup(renderGroup)
  readonly index: ReturnType<typeof table>
  readonly sources: ReturnType<typeof table>
  count = 0
  constructor(previous?: SurfaceLight) {
    super()
    this.index = previous?.index ?? table(1)
    this.sources = previous?.sources ?? table(4)
    if (previous) {
      this.count = previous.count
      this.globalCount.value = previous.globalCount.value
      this.pitch.value = previous.pitch.value
      this.origin.value.copy(previous.origin.value)
      this.dimensions.value.copy(previous.dimensions.value)
    }
    this.name = 'Scene direct illumination'
  }
  sync(data: Float32Array, moved: boolean) {
    const oldIndex = this.index.node.value,
      oldSources = this.sources.node.value
    if (moved || this.count !== data.length / stride) {
      this.count = data.length / stride
      const grid = buildLightGrid(data, this.count)
      this.origin.value.copy(grid.min)
      this.dimensions.value.copy(grid.size)
      this.pitch.value = grid.step
      this.globalCount.value = grid.globalCount
      this.index.upload(grid.entries)
    }
    this.sources.upload(data)
    // A resized texture requires fresh material bindings on both backends.
    return oldIndex !== this.index.node.value || oldSources !== this.sources.node.value
      ? new SurfaceLight(this)
      : this
  }
  override dispose() {
    this.index.dispose()
    this.sources.dispose()
  }
}

// Use the renderer's own material lighting model. This adds reflected
// diffuse/specular before tone mapping, fog and postprocessing, with no
// screen-space glow sprites or extra camera-dependent light selection.
export class SurfaceLightNode extends AnalyticLightNode<SurfaceLight> {
  override setup(builder: NodeBuilder) {
    const light = this.light!
    const { origin, dimensions, pitch } = light
    const globalCount = int(light.globalCount)
    const read = (table: typeof light.index.node, offset: Node<'int'>) =>
      table.load(ivec2(offset.mod(int(textureWidth)), offset.div(int(textureWidth))))
    // Initialize the accumulators before the dynamic loop. Otherwise the
    // shader declares them inside it and only the last bulb survives.
    const { directDiffuse, directSpecular } = builder.getContext().reflectedLight as {
      directDiffuse: Node<'vec3'>
      directSpecular: Node<'vec3'>
    }
    directDiffuse.toStack()
    directSpecular.toStack()
    Fn(() => {
      const cell = positionWorld.sub(origin).div(pitch).floor().toVar()
      const inside = cell.x
        .min(cell.y)
        .min(cell.z)
        .greaterThanEqual(0)
        .and(cell.x.lessThan(dimensions.x))
        .and(cell.y.lessThan(dimensions.y))
        .and(cell.z.lessThan(dimensions.z))
      If(inside.or(globalCount.greaterThan(0)), () => {
        // An unbounded lamp can illuminate fragments outside the finite grid.
        // Keep both offset reads in bounds there even on strict backends.
        const start = int(0).toVar()
        const total = int(light.globalCount).toVar()
        If(inside, () => {
          const key = int(cell.x.add(dimensions.x.mul(cell.y.add(dimensions.y.mul(cell.z)))))
            .add(globalCount)
            .toVar()
          start.assign(int(read(light.index.node, key).x))
          const end = int(read(light.index.node, key.add(int(1))).x)
          total.addAssign(end.sub(start))
        })
        Loop<'int'>({ start: 0, end: total, type: 'int', condition: '<' }, ({ i }) => {
          const ref = i.toVar()
          If(i.greaterThanEqual(globalCount), () => {
            ref.addAssign(start.sub(globalCount))
          })
          const base = int(read(light.index.node, ref).x)
            .mul(int(stride / 4))
            .toVar()
          const source = read(light.sources.node, base).toVar()
          const ray = source.xyz.sub(positionWorld).toVar()
          const d2 = ray.dot(ray).toVar()
          const range2 = source.w.mul(source.w)
          If(d2.lessThan(range2).or(range2.equal(0)).and(d2.greaterThan(1e-10)), () => {
            const power = read(light.sources.node, base.add(int(1))).toVar()
            const beam = read(light.sources.node, base.add(int(2))).toVar()
            const direction = ray.div(d2.sqrt()).toVar()
            const cosine = direction.negate().dot(beam.xyz)
            const aperture = beam.w
              .lessThan(0)
              .select(float(1), smoothstep(beam.w, beam.w.mul(0.61).add(0.39), cosine))
            // Inverse square with a finite emitter radius and a smooth edge.
            const q = range2.equal(0).select(float(0), d2.div(range2))
            const fade = q.mul(q).oneMinus()
            const energy = aperture.mul(fade).mul(fade).div(d2.max(power.w))
            builder.lightsNode.setupDirectLight(builder, this, {
              lightDirection: cameraViewMatrix.mul(vec4(direction, 0)).xyz,
              lightColor: power.xyz.mul(energy),
            })
          })
        })
      })
    }, 'void')()
    return undefined
  }
}

import {
  CustomBlending,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  OneFactor,
  OneMinusSrcAlphaFactor,
  PlaneGeometry,
} from 'three'
import {
  attribute,
  float,
  cameraProjectionMatrix,
  cameraViewMatrix,
  instanceIndex,
  int,
  ivec2,
  mix,
  mrt,
  positionGeometry,
  renderGroup,
  screenSize,
  smoothstep,
  uniform,
  varying,
  vec3,
  vec4,
} from 'three/tsl'
import { MeshBasicNodeMaterial } from 'three/webgpu'
import { textureWidth } from './light-table'
import type { ProductLight } from './product-light'

// A single depth-tested draw for the whole site. Only optical footprints grow on
// screen. No scene geometry, picking bounds or physical emitter positions change.
export function createProductOptics(light: ProductLight, diameters: Float32Array) {
  const geometry = new InstancedBufferGeometry()
  const plane = new PlaneGeometry()
  geometry.setIndex(plane.index)
  geometry.setAttribute('position', plane.attributes.position!)
  geometry.setAttribute('normal', plane.attributes.normal!)
  plane.dispose()
  const diameter = new InstancedBufferAttribute(diameters, 1)
  geometry.setAttribute('lampDiameter', diameter)
  geometry.instanceCount = diameters.length
  const material = new MeshBasicNodeMaterial({
    depthTest: true,
    depthWrite: false,
    blending: CustomBlending,
    blendSrc: OneFactor,
    blendDst: OneFactor,
    blendSrcAlpha: OneFactor,
    blendDstAlpha: OneMinusSrcAlphaFactor,
    transparent: true,
    fog: false,
  })
  const soft = uniform(0).setGroup(renderGroup)
  const hdr = uniform(0).setGroup(renderGroup)
  const room = uniform(1).setGroup(renderGroup)
  const uv = ivec2(
    int(instanceIndex).mod(int(textureWidth)),
    int(instanceIndex).div(int(textureWidth)),
  )
  const pos = light.positions.node.load(uv)
  const flux = light.flux.node.load(uv)
  const level = light.program.node.load(ivec2(int(flux.w), 0)).x
  const emission = flux.rgb.mul(level).div(1.5)
  const size = attribute<'float'>('lampDiameter', 'float')
  const view = cameraViewMatrix.mul(vec4(pos.xyz, 1))
  const depth = view.z.negate().max(0.1)
  const pixels = screenSize.y.mul(cameraProjectionMatrix.mul(vec4(0, 1, 0, 0)).y).div(depth.mul(2))
  const apparent = float(pixels.mul(size.max(0.015)))
  const large = smoothstep(0.048, 0.057, size)
  const body = smoothstep(0.019, 0.032, size)
  const diffuse = pixels.mul(mix(0.385, 0.66, body)).clamp(6, 330)
  const hot = apparent.mul(mix(2.36, 1.42, large)).clamp(4.7, 165)
  const spread = mix(hot, diffuse, soft.greaterThan(0).select(1, 0))
  const shift = size.mul(1.12).min(depth.mul(0.12))
  const clip = cameraProjectionMatrix.mul(vec4(view.xyz.mul(shift.div(depth).oneMinus()), 1))
  const offset = positionGeometry.xy.mul(2).mul(spread).div(screenSize).mul(clip.w)
  const lit = emission.r
    .max(emission.g)
    .max(emission.b)
    .greaterThan(0.0001)
    .and(view.z.lessThan(-0.045))
    .and(size.greaterThan(0))
  material.vertexNode = mix(vec4(2, 2, 2, 1), vec4(clip.xy.add(offset), clip.zw), float(lit))
  const q = varying(positionGeometry.xy.mul(2))
  const radius = q.length()
  const lamp = varying(emission.mul(room).mul(mix(0.56, 0.95, body)))
  const hue = lamp.mul(vec3(1, 0.86, 0.87))
  const lensStrength = varying(
    apparent
      .mul(1.48)
      .min(1)
      .mul(smoothstep(5, 44, apparent).mul(-0.96).add(1))
      .mul(mix(1, 2.05, body))
      .mul(mix(1, 0.17, large)),
  )
  const ellipse = q.x.mul(q.x).mul(varying(large).mul(3.6).add(1)).add(q.y.mul(q.y))
  const core = hue
    .mul(5.3)
    .add(lamp.r.max(lamp.g).max(lamp.b).mul(0.13))
    .mul(ellipse.mul(-7).exp())
    .mul(lensStrength)
    .mul(hdr)
  const halo = radius.mul(-5.4).exp().mul(0.36).add(radius.mul(radius).mul(-3.75).exp().mul(0.12))
  const center = radius.mul(radius).mul(-102).exp()
  const glow = hue
    .mul(halo.add(center.mul(0.84)))
    .mul(soft)
    .mul(varying<'float'>(smoothstep(0.12, 1.04, apparent)))
  // The main pass uses alpha as the sky mask. Leave distant sky, normals
  // and the emission MRT untouched at the edges of each billboard.
  const radiance = core.add(glow)
  material.colorNode = radiance
  material.opacityNode = radiance.r.max(radiance.g).max(radiance.b).mul(4).clamp()
  material.mrtNode = mrt({ normal: vec4(0), emission: vec4(0) })
  const mesh = new Mesh(geometry, material)
  mesh.name = 'Visible lamp cores'
  // Each core already follows its source. Masking the shared draw loses even the focused lights.
  mesh.userData.viewFocusShared = true
  mesh.frustumCulled = false
  mesh.raycast = () => {}
  mesh.renderOrder = 900
  light.add(mesh)
  return {
    update(next: Float32Array) {
      diameter.array.set(next)
      diameter.needsUpdate = true
    },
    set(mode: number, amount: number, dusk: number) {
      soft.value = mode === 1 ? amount : 0
      hdr.value = mode === 2 ? 1 : 0
      room.value = 0.32 + 0.68 * dusk
      mesh.visible = !!(hdr.value || soft.value)
    },
    dispose() {
      mesh.removeFromParent()
      geometry.dispose()
      material.dispose()
    },
  }
}

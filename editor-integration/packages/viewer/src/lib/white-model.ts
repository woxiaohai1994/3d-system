import type { Material, Mesh, Object3D, Scene } from 'three'
import {
  color,
  diffuseColor,
  float,
  materialEmissive,
  materialMetalness,
  materialRoughness,
  uniform,
  renderGroup,
  mix,
} from 'three/tsl'
import {
  MeshLambertNodeMaterial,
  type MeshStandardNodeMaterial,
  type Node,
  type NodeMaterial,
  type WebGPURenderer,
} from 'three/webgpu'
import { isModelLightSurface } from '../systems/item-light/model-lights'
import { SCENE_LAYER } from './layers'

type Appearance = { shading?: 'solid' | 'rendered'; textures: boolean; depthMode: boolean; keepLightsInClay: boolean }
const SOURCE = 0
const PAINT = 1
const LUMINOUS_PAINT = 2
const KEEP_PRODUCT = 3

export function appearanceMode(state: Appearance) {
  if (state.textures || state.depthMode) return 0
  return state.keepLightsInClay ? 1 : 2
}

export function surfaceRole(object: Object3D, scene: Scene, material: Material) {
  const mesh = object as Mesh & { isQuadMesh?: boolean }
  if (
    !scene.isScene ||
    scene.overrideMaterial ||
    !mesh.isMesh ||
    mesh.isQuadMesh ||
    !mesh.layers.isEnabled(SCENE_LAYER) ||
    !material.allowOverride ||
    !material.colorWrite ||
    !material.depthTest
  )
    return SOURCE
  if (mesh.userData.pascalKeepMaterialInClay) return KEEP_PRODUCT
  return isModelLightSurface(mesh) || mesh.userData.slotId === 'glass' ? LUMINOUS_PAINT : PAINT
}

// Three converts native and node materials here once per shader variant. Specialise
// the builder only, so changing the view never replaces a material or a draw batch.
export function installWhiteModel(renderer: WebGPURenderer, read: () => Appearance) {
  const library = renderer.library
  const convert = library.fromMaterial.bind(library)
  // Static imported meshes can skip object updates. The shared render group
  // still refreshes on every pass, including when only the view mode changed.
  const appearance = uniform(0)
    .setGroup(renderGroup)
    .onRenderUpdate(() => appearanceMode(read()))
  const role = uniform(0).onObjectUpdate(({ object, scene, material }) =>
    object && scene && material ? surfaceRole(object, scene, material) : SOURCE,
  )
  const mode = appearance
    .equal(1)
    .select(
      role.lessThan(KEEP_PRODUCT).select(role, float(0)),
      appearance.greaterThan(1).select(role.min(1), float(0)),
    )
  const paint = mode.greaterThan(0)
  const solid = uniform(0)
    .setGroup(renderGroup)
    .onRenderUpdate(() => (read().shading === 'solid' ? 1 : 0))
  const matte = solid.greaterThan(0).and(role.greaterThan(SOURCE))
  const white = color(0xebebeb)
  library.fromMaterial = (material) => {
    const base = convert(material) as MeshStandardNodeMaterial & {
      isMeshBasicNodeMaterial?: boolean
      isMeshLambertNodeMaterial?: boolean
    }
    if (
      !base ||
      !material.allowOverride ||
      !material.depthTest ||
      !material.colorWrite ||
      base.fragmentNode ||
      !(
        base.isMeshStandardNodeMaterial ||
        base.isMeshLambertNodeMaterial ||
        base.isMeshBasicNodeMaterial
      )
    )
      return base
    if (base.isMeshBasicNodeMaterial && base.transparent && !base.depthWrite && base.opacityNode)
      return base

    const node: MeshStandardNodeMaterial = Object.create(base)
    node.setupDiffuseColor = (builder) => {
      base.setupDiffuseColor(builder)
      // Do this after alpha testing and instance colour multiplication, not before.
      diffuseColor.rgb.assign(mix(diffuseColor.rgb, white.rgb, mode.min(1)))
    }
    if (base.isMeshStandardNodeMaterial) {
      node.metalnessNode = paint.or(matte).select(
        float(0),
        (base.metalnessNode ?? materialMetalness) as Node<'float'>,
      )
      node.roughnessNode = paint.or(matte).select(
        matte.select(float(1), float(0.88)),
        (base.roughnessNode ?? materialRoughness) as Node<'float'>,
      )
    }
    if (base.isMeshBasicNodeMaterial && !base.lightMap && !base.envMap && !base.lightsNode) {
      // Unlit import slots need to receive the scene lights only in clay mode.
      const lit: NodeMaterial = node
      lit.setupLightingModel = MeshLambertNodeMaterial.prototype.setupLightingModel
      lit.setupLighting = (builder) =>
        mix(diffuseColor.rgb, base.setupLighting.call(lit, builder) as Node<'vec3'>, mode.min(1))
    } else if (base.emissive || base.emissiveNode) {
      const emission = (base.emissiveNode ?? materialEmissive) as Node<'vec3'>
      const enabled: Node<'float'> = mode.equal(float(PAINT)).select(float(0), float(1))
      node.emissiveNode = emission.mul(enabled)
    }
    return node
  }
}

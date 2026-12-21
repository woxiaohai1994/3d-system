import { expect, test } from 'bun:test'
import { Color, DoubleSide, InstancedMesh, Mesh, MeshStandardMaterial, Scene, Texture } from 'three'
import { float, positionLocal, vec3 } from 'three/tsl'
import {
  MeshBasicNodeMaterial,
  MeshStandardNodeMaterial,
  QuadMesh,
  type WebGPURenderer,
} from 'three/webgpu'
import { GRID_LAYER, IN_FRONT_LAYER, OVERLAY_LAYER, SCENE_LAYER, ZONE_LAYER } from './layers'
import { appearanceMode, surfaceRole, installWhiteModel } from './white-model'
import { installInstancePrograms } from './instance-program'

const state = { textures: false, depthMode: false, keepLightsInClay: true }
function library() {
  const renderer = {
    library: { fromMaterial: (material: unknown) => material },
  } as unknown as WebGPURenderer
  installWhiteModel(renderer, () => state)
  return renderer.library
}

test('view changes use one render parameter without repainting static meshes', () => {
  expect(appearanceMode(state)).toBe(1)
  expect(appearanceMode({ ...state, textures: true })).toBe(0)
  expect(appearanceMode({ ...state, depthMode: true })).toBe(0)
  expect(appearanceMode({ ...state, keepLightsInClay: false })).toBe(2)
  const mesh = new Mesh()
  const source = new MeshStandardMaterial({
    color: 0x123456,
    emissive: 0xff4000,
    emissiveIntensity: 2,
  })
  const scene = new Scene()
  expect(surfaceRole(mesh, scene, source)).toBe(1)
  mesh.userData.slotId = 'glass'
  expect(surfaceRole(mesh, scene, source)).toBe(2)
  mesh.userData.pascalKeepMaterialInClay = true
  expect(surfaceRole(mesh, scene, source)).toBe(3)
  expect(source.emissiveIntensity).toBe(2)
  expect(source.color.getHex()).toBe(0x123456)
})

test('instanced leaf masks, wind, opacity and authorship survive both modes', () => {
  const leaf = new MeshStandardNodeMaterial({
    color: 0x2e3b1c,
    map: new Texture(),
    alphaTest: 0.5,
    side: DoubleSide,
    vertexColors: true,
  })
  leaf.maskNode = float(1).greaterThan(0)
  leaf.colorNode = vec3(0)
  leaf.positionNode = positionLocal
  const bush = new InstancedMesh(undefined, leaf, 2)
  bush.setColorAt(0, new Color(0))
  const version = leaf.version
  const node = library().fromMaterial(leaf) as MeshStandardNodeMaterial
  expect(node.setupDiffuseColor).not.toBe(leaf.setupDiffuseColor)
  expect(node.map).toBe(leaf.map)
  expect(node.alphaTest).toBe(0.5)
  expect(node.side).toBe(DoubleSide)
  expect(node.positionNode).toBe(leaf.positionNode)
  expect(node.maskNode).toBe(leaf.maskNode)
  expect(leaf.metalnessNode).toBeNull()
  expect(leaf.roughnessNode).toBeNull()
  expect(leaf.emissiveNode).toBeNull()
  expect(leaf.color.getHexString()).toBe('2e3b1c')
  expect(bush.instanceColor?.getX(0)).toBe(0)
  expect(bush.material).toBe(leaf)
  expect(leaf.version).toBe(version)
})

test('depth, shadows, optical effects, helpers and the fullscreen composite stay untouched', () => {
  const scene = new Scene()
  const mesh = new Mesh()
  const m = mesh.material
  expect(surfaceRole(new QuadMesh(m), scene, m)).toBe(0)
  for (const layer of [GRID_LAYER, OVERLAY_LAYER, ZONE_LAYER, IN_FRONT_LAYER]) {
    mesh.layers.set(layer)
    expect(surfaceRole(mesh, scene, m)).toBe(0)
  }
  mesh.layers.set(SCENE_LAYER)
  scene.overrideMaterial = new MeshBasicNodeMaterial()
  expect(surfaceRole(mesh, scene, m)).toBe(0)
  scene.overrideMaterial = null
  m.colorWrite = false
  expect(surfaceRole(mesh, scene, m)).toBe(0)
  const fx = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false })
  fx.opacityNode = float(0.75)
  expect(library().fromMaterial(fx)).toBe(fx)
})

test('equivalent instance buffers share naming without aliasing buffers or custom names', () => {
  const backend = {
    isWebGPUBackend: true,
    createNodeBuilder: () => ({
      getUniformFromNode: (node: object, type: string, stage: string, name?: string) => ({
        node,
        type,
        stage,
        name,
      }),
    }),
  }
  installInstancePrograms({ backend } as unknown as WebGPURenderer)
  const a = backend.createNodeBuilder(),
    b = backend.createNodeBuilder()
  const x = {},
    y = {}
  const one = a.getUniformFromNode(x, 'buffer', 'vertex')
  const other = b.getUniformFromNode(y, 'buffer', 'vertex')
  expect(one.name).toBeTruthy()
  expect(one.name).toBe(other.name)
  expect(one.node).not.toBe(other.node)
  expect(a.getUniformFromNode(x, 'buffer', 'fragment').name).toBe(one.name)
  expect(a.getUniformFromNode(y, 'buffer', 'vertex').name).not.toBe(one.name)
  expect(a.getUniformFromNode(y, 'buffer', 'vertex', 'bones').name).toBe('bones')
  expect(a.getUniformFromNode(y, 'texture', 'vertex').name).toBeUndefined()
})

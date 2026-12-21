import { expect, test } from 'bun:test'
import { _roots, act, createRoot, extend } from '@react-three/fiber'
import { createElement } from 'react'
import {
  BoxGeometry,
  Group,
  OrthographicCamera,
  PerspectiveCamera,
  Mesh,
  MeshBasicMaterial,
  Raycaster,
  Vector3,
  type WebGLRenderer,
} from 'three'
import { MeshBasicNodeMaterial } from 'three/webgpu'
import useEditor from '../../../store/use-editor'
import { HandleArrow, hitAreaRaycast, InvisibleHandleHitArea } from './handle-arrow'

extend({ Mesh, Group })

test('an occluded handle does not sort ahead of a nearer scene body', () => {
  const geometry = new BoxGeometry(0.5, 0.5, 0.5)
  const material = new MeshBasicMaterial()
  const body = new Mesh(geometry, material)
  body.position.z = 1
  body.updateMatrixWorld()
  const handle = new Mesh(geometry, material)
  handle.position.z = 2
  handle.raycast = hitAreaRaycast
  handle.updateMatrixWorld()

  const raycaster = new Raycaster(new Vector3(0, 0, 0), new Vector3(0, 0, 1))
  const hits = raycaster.intersectObjects([body, handle], false)

  expect(hits[0]?.object).toBe(body)
  expect(hits.find((hit) => hit.object === handle)?.distance).toBeGreaterThan(
    hits.find((hit) => hit.object === body)?.distance ?? Number.POSITIVE_INFINITY,
  )

  geometry.dispose()
  material.dispose()
})

test('mounted handles disable synchronously during placement drags and restore after release', async () => {
  const previousDragMode = useEditor.getState().placementDragMode
  const actGlobal = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }
  const previousAct = actGlobal.IS_REACT_ACT_ENVIRONMENT
  actGlobal.IS_REACT_ACT_ENVIRONMENT = true
  const canvas = new EventTarget() as HTMLCanvasElement
  const root = createRoot(canvas)
  const geometry = new BoxGeometry(1, 1, 1)
  const material = new MeshBasicNodeMaterial()
  try {
    useEditor.setState({ placementDragMode: true })
    await root.configure({
      gl: { render() {}, setSize() {}, setPixelRatio() {} } as unknown as WebGLRenderer,
      frameloop: 'never',
      dpr: 1,
      size: { width: 100, height: 100, top: 0, left: 0 },
    })
    const render = (scale: number) =>
      createElement(InvisibleHandleHitArea, {
        geometry,
        material,
        scale,
        onPointerDown() {},
        onPointerEnter() {},
        onPointerLeave() {},
      })
    await act(async () => root.render(render(1)))
    const scene = _roots.get(canvas)!.store.getState().scene
    const handle = scene.children[0] as Mesh
    scene.updateMatrixWorld(true)
    const raycaster = new Raycaster(new Vector3(0, 0, 2), new Vector3(0, 0, -1))
    raycaster.layers.enableAll()
    expect(raycaster.intersectObject(handle)).toHaveLength(0)
    useEditor.setState({ placementDragMode: false })
    expect(handle.raycast).toBe(hitAreaRaycast)
    expect(raycaster.intersectObject(handle).length).toBeGreaterThan(0)
    useEditor.setState({ placementDragMode: true })
    expect(raycaster.intersectObject(handle)).toHaveLength(0)
    await act(async () => root.render(render(2)))
    expect(raycaster.intersectObject(handle)).toHaveLength(0)
    await act(async () => root.render(null))
    const detachedRaycast = handle.raycast
    useEditor.setState({ placementDragMode: false })
    expect(handle.raycast).toBe(detachedRaycast)
  } finally {
    await act(async () => root.render(null))
    _roots.delete(canvas)
    geometry.dispose()
    material.dispose()
    useEditor.setState({ placementDragMode: previousDragMode })
    actGlobal.IS_REACT_ACT_ENVIRONMENT = previousAct
  }
})

test('a close perspective view shrinks the move cross and releases its old hit area', async () => {
  const canvas = new EventTarget() as HTMLCanvasElement
  const root = createRoot(canvas)
  const camera = new PerspectiveCamera(36, 1, 0.01, 100)
  const previous = useEditor.getState().placementDragMode
  const actGlobal = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }
  const old = actGlobal.IS_REACT_ACT_ENVIRONMENT
  actGlobal.IS_REACT_ACT_ENVIRONMENT = true
  try {
    useEditor.setState({ placementDragMode: false })
    await root.configure({
      gl: { render() {}, setSize() {}, setPixelRatio() {} } as unknown as WebGLRenderer,
      frameloop: 'never',
      camera,
      dpr: 2,
      size: { width: 900, height: 900, top: 0, left: 0 },
    })
    await act(async () =>
      root.render(
        createElement(HandleArrow, {
          placement: { position: [0, 0, 0], baseScale: 0.65 },
          shape: 'chevron',
          cursor: 'move',
          hover: false,
          onPointerDown() {},
          onHoverChange() {},
        }),
      ),
    )
    const store = _roots.get(canvas)!.store
    const scene = store.getState().scene
    const rig = scene.children[0] as Group
    // OBJ/STL exporters traverse invisible descendants, so capture visibility alone is insufficient.
    expect(rig.userData.pascalExport).toBe('strip')
    const ray = new Raycaster()
    ray.layers.enableAll()
    const frame = (z: number) => {
      camera.position.set(0, 0, z)
      camera.updateMatrixWorld(true)
      store.getState().advance(1)
      scene.updateMatrixWorld(true)
    }
    const hit = (x: number) => {
      ray.set(new Vector3(x, 0, camera.position.z), new Vector3(0, 0, -1))
      return ray.intersectObject(rig, true).length > 0
    }
    frame(0.8)
    const pixelSize =
      (rig.scale.x * 0.65 * 0.744 * 900 * camera.projectionMatrix.elements[5]!) / 1.6
    expect(pixelSize).toBeCloseTo(64)
    expect(hit(0)).toBe(true)
    expect(hit(0.08)).toBe(false)
    frame(18)
    expect(rig.scale.x).toBe(1)
    expect(hit(0.08)).toBe(true)
    frame(0.8)
    store.setState({ camera: new OrthographicCamera(-1, 1, 1, -1) })
    store.getState().advance(2)
    expect(rig.scale.x).toBe(1)
  } finally {
    await act(async () => root.render(null))
    _roots.delete(canvas)
    useEditor.setState({ placementDragMode: previous })
    actGlobal.IS_REACT_ACT_ENVIRONMENT = old
  }
})

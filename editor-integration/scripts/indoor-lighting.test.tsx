import { expect, test } from 'bun:test'
import { sceneRegistry, useScene, WallNode, WindowNode } from '@pascal-app/core'
import { useViewer } from '@pascal-app/viewer'
import { create } from '@react-three/test-renderer'
import { Group, Mesh, MeshStandardMaterial } from 'three'
import { IndoorLighting } from '../apps/editor/components/indoor-lighting'

test('window lights restore shared glass on depth, deletion and unmount', async () => {
  const state = useScene.getState(),
    viewer = useViewer.getState()
  const wall = WallNode.parse({ start: [0, 0], end: [4, 0], frontSide: 'exterior' })
  const window = WindowNode.parse({
    parentId: wall.id,
    wallId: wall.id,
    position: [1, 1, 0],
    width: 1,
    height: 1,
  })
  const host = new Group()
  const shared = new MeshStandardMaterial({ opacity: 0.2, transparent: true })
  const pane = new Mesh(undefined, shared)
  const frame = new Mesh(undefined, shared)
  pane.userData.slotId = 'glass'
  host.add(pane, frame)
  sceneRegistry.byType.window!.add(window.id)
  sceneRegistry.nodes.set(window.id, host)
  useScene.setState({ nodes: { [wall.id]: wall, [window.id]: window }, rootNodeIds: [] })
  useViewer.setState({ shading: 'rendered', sceneTheme: 'night', textures: true, depthMode: false })
  const renderer = await create(<IndoorLighting />)
  const tick = () => renderer.advanceFrames(1, 1 / 60)
  try {
    await tick()
    const lit = pane.material
    expect(lit).not.toBe(shared)
    expect(lit.emissive.r).toBeGreaterThan(lit.emissive.b)
    expect(frame.material).toBe(shared)
    expect(shared.emissive.r).toBe(0)
    await tick()
    expect(pane.material).toBe(lit)
    useViewer.setState({ sceneTheme: 'studio' })
    await tick()
    expect(pane.material).toBe(shared)
    expect(pane.material.opacity).toBe(0.2)
    useViewer.setState({ sceneTheme: 'night' })
    await tick()
    expect(pane.material.emissiveIntensity).toBeGreaterThan(0)
    viewer.setModelAppearance('clay')
    const clay = shared.clone()
    pane.material = clay
    await tick()
    expect(pane.material).not.toBe(clay)
    expect(pane.material.emissive).toEqual(lit.emissive)
    viewer.setKeepLightsInClay(false)
    await tick()
    expect(pane.material).toBe(clay)
    viewer.setKeepLightsInClay(true)
    await tick()
    expect(pane.material).not.toBe(clay)
    pane.material = shared
    viewer.setModelAppearance('materials')
    await tick()
    expect(pane.material).not.toBe(shared)
    clay.dispose()
    useViewer.setState({ depthMode: true })
    await tick()
    expect(pane.material).toBe(shared)
    useViewer.setState({ depthMode: false })
    await tick()
    expect(pane.material).not.toBe(shared)
    sceneRegistry.nodes.delete(window.id)
    await tick()
    expect(pane.material).toBe(shared)
    sceneRegistry.nodes.set(window.id, host)
    await tick()
    expect(pane.material).not.toBe(shared)
  } finally {
    await renderer.unmount()
    sceneRegistry.byType.window!.delete(window.id)
    sceneRegistry.nodes.delete(window.id)
    useScene.setState(state)
    useViewer.setState(viewer)
    pane.geometry.dispose()
    frame.geometry.dispose()
    shared.dispose()
  }
  expect(pane.material).toBe(shared)
})

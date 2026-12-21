import { expect, spyOn, test } from 'bun:test'
import { sceneRegistry, usePlaybackTransforms, useScene } from '@pascal-app/core'
import { SCENE_LAYER, temporarilyHideInstances, useViewer } from '@pascal-app/viewer'
import { type BatchedMesh, BoxGeometry, Group, Matrix4, Mesh, MeshStandardMaterial } from 'three'
import { collectBatchCandidate } from './candidates'
import {
  captureChangedNodes,
  resetNodeBatchState,
  runBatchFrame,
  subscribeBatchInteractions,
} from './system'

test('static hosted items retain full detail, independent visibility, gestures and playback', () => {
  let now = 0
  const clock = spyOn(performance, 'now').mockImplementation(() => now)
  const scene = useScene.getState(),
    viewer = useViewer.getState(),
    playback = usePlaybackTransforms.getState()
  const root = new Group(),
    table = new Group()
  table.position.x = 2
  root.add(table)
  table.userData.itemModelSettled = true
  const geometry = new BoxGeometry(),
    material = new MeshStandardMaterial()
  const ids = ['item_0', 'item_1', 'item_2', 'item_3']
  sceneRegistry.clear()
  resetNodeBatchState()
  sceneRegistry.nodes.set('level_test', root)
  sceneRegistry.byType.level.add('level_test')
  sceneRegistry.nodes.set('item_table', table)
  sceneRegistry.byType.item.add('item_table')
  const meshes = ids.map((id, i) => {
    const mesh = new Mesh(geometry, material)
    mesh.position.x = i
    mesh.userData.itemModelSettled = true
    table.add(mesh)
    sceneRegistry.nodes.set(id, mesh)
    sceneRegistry.byType.item.add(id)
    return mesh
  })
  useScene.setState({
    nodes: {
      level_test: { id: 'level_test', type: 'level' },
      item_table: {
        id: 'item_table',
        type: 'item',
        parentId: 'level_test',
        children: ids,
        visible: true,
      },
      ...Object.fromEntries(
        ids.map((id) => [
          id,
          { id, type: 'item', parentId: 'item_table', children: [], visible: true },
        ]),
      ),
    },
    dirtyNodes: new Set(),
    materials: {},
    rootNodeIds: [],
  } as never)
  useViewer.setState({
    selection: { ...viewer.selection, selectedIds: [], levelId: null },
    hoveredId: null,
    externalSelectedIds: [],
    previewSelectedIds: [],
    levelMode: 'stacked',
  })
  const release = subscribeBatchInteractions(() => {})
  const wake = { current: null as ReturnType<typeof setTimeout> | null }
  const frame = () => runBatchFrame(() => {}, wake)
  const settle = () => {
    frame()
    now += 201
    frame()
  }
  const packed = () => root.children.find((c) => c.name === 'item-batch') as BatchedMesh
  const visible = () => meshes.map((m) => m.layers.isEnabled(SCENE_LAYER))
  try {
    expect(collectBatchCandidate('item_0')?.entries[0]?.hosted).toBe(true)
    table.userData.itemHasAnimations = true
    expect(collectBatchCandidate('item_0')).toBeNull()
    table.userData.itemHasAnimations = false
    settle()
    expect(visible()).toEqual([false, false, false, false])
    const batch = packed()
    expect(batch.instanceCount).toBe(4)
    const restore = temporarilyHideInstances([meshes[0]!])
    expect(batch.getVisibleAt(0)).toBe(false)
    expect(batch.getVisibleAt(1)).toBe(true)
    restore()
    expect(batch.getVisibleAt(0)).toBe(true)
    const show = temporarilyHideInstances([table])
    expect(ids.every((_, i) => !batch.getVisibleAt(i))).toBe(true)
    show()
    useViewer.setState({ hoveredId: 'item_0' })
    frame()
    expect(visible()).toEqual([true, false, false, false])
    useViewer.setState({ hoveredId: 'item_table' })
    frame()
    expect(visible()).toEqual([true, true, true, true])
    useViewer.setState({ hoveredId: null })
    settle()
    table.position.x = 17
    useScene.getState().dirtyNodes.add('item_table' as never)
    captureChangedNodes()
    useScene.getState().dirtyNodes.clear()
    frame()
    expect(visible()).toEqual([true, true, true, true])
    settle()
    const mat = new Matrix4()
    const xs = ids
      .map((_, i) => {
        packed().getMatrixAt(i, mat)
        return mat.elements[12]
      })
      .sort((a, b) => a - b)
    expect(xs).toEqual([17, 18, 19, 20])
    usePlaybackTransforms.setState({
      poses: new Map([['item_table', { position: [1, 0, 0], rotation: [0, 0, 0] }]]),
    })
    expect(visible()).toEqual([true, true, true, true])
    settle()
    expect(visible()).toEqual([true, true, true, true])
    usePlaybackTransforms.setState({ poses: new Map() })
    settle()
    expect(visible()).toEqual([false, false, false, false])
  } finally {
    release()
    resetNodeBatchState()
    if (wake.current) clearTimeout(wake.current)
    sceneRegistry.clear()
    useScene.setState(scene, true)
    useViewer.setState(viewer, true)
    usePlaybackTransforms.setState(playback, true)
    geometry.dispose()
    material.dispose()
    clock.mockRestore()
  }
})

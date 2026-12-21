// Load Three before the viewer registers its CommonJS rendering bridge.
import 'three'
import { expect, test } from 'bun:test'
import { type AnyNode, BuildingNode, emitter, LevelNode, useScene } from '@pascal-app/core'
import { useEditor, useInteractionScope } from '@pascal-app/editor'
import { useViewer } from '@pascal-app/viewer'
import { editInstalledLight } from './installed-lights'
import { StringLightNode } from './schema'

test('selecting a listed string changes its building and storey together without camera commands', () => {
  const scene = useScene.getState()
  const viewer = useViewer.getState()
  const editor = useEditor.getState()
  const scope = useInteractionScope.getState()
  const a = BuildingNode.parse({})
  const b = BuildingNode.parse({})
  const lower = LevelNode.parse({ level: 0, parentId: a.id })
  const upper = LevelNode.parse({ level: 1, parentId: b.id })
  const first = StringLightNode.parse({ parentId: lower.id })
  const second = StringLightNode.parse({ parentId: upper.id })
  const nodes = Object.fromEntries(
    [a, b, lower, upper, first, second].map((n) => [n.id, n as unknown as AnyNode]),
  )
  const cameraEvents: string[] = []
  const onEvent = (key: string | symbol) => {
    if (String(key).startsWith('camera-controls:')) cameraEvents.push(String(key))
  }
  emitter.on('*', onEvent)
  try {
    useScene.setState({ nodes })
    useEditor.setState({ tool: null })
    scope.end()
    viewer.setSelection({
      buildingId: a.id,
      levelId: lower.id,
      zoneId: 'zone_main',
      selectedIds: [first.id, second.id],
    })
    editInstalledLight(second.id)
    expect(useViewer.getState().selection).toEqual({
      buildingId: b.id,
      levelId: upper.id,
      zoneId: null,
      selectedIds: [second.id],
    })
    editInstalledLight(first.id)
    expect(useViewer.getState().selection).toEqual({
      buildingId: a.id,
      levelId: lower.id,
      zoneId: null,
      selectedIds: [first.id],
    })
    expect(useViewer.getState().cameraMode).toBe(viewer.cameraMode)
    expect(cameraEvents).toEqual([])
  } finally {
    emitter.off('*', onEvent)
    useViewer.setState(viewer)
    useEditor.setState(editor)
    useInteractionScope.setState(scope)
    useScene.setState(scene)
  }
})

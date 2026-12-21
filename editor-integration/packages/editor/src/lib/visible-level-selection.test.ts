import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import {
  type AnyNodeDefinition,
  BuildingNode,
  emitter,
  LevelNode,
  loadPlugin,
  nodeRegistry,
  useScene,
  WallNode,
  type WindowEvent,
  WindowNode,
} from '@pascal-app/core'
import { useViewer } from '@pascal-app/viewer'
import { create } from '@react-three/test-renderer'
import { act, createElement } from 'react'
import { SelectionManager } from '../components/editor/selection-manager'
import useEditor, { DEFAULT_PERSISTED_EDITOR_UI_STATE } from '../store/use-editor'
import { syncEditorSelectionFromCurrentScene } from './scene'
import useInteractionScope from '../store/use-interaction-scope'
import {
  type EditorHostPanel,
  editorHostPanelRegistry,
  registerEditorHostPanel,
} from './plugin-panels'
import {
  isNodeOnSelectableLevel,
  isPickingVisibleLevelTarget,
  preparePanelTargetSelection,
} from './selection-routing'

describe('3D panel target selection', () => {
  const upperWindow = WindowNode.parse({ id: 'window_upper', parentId: 'wall_upper' })
  const panel: EditorHostPanel = {
    id: 'test:picker',
    label: 'Pick a target',
    pluginId: 'test:plugin',
    icon: { kind: 'url', src: '/test.svg' },
    component: async () => ({ default: () => null }),
    selectionScope: 'visible-levels',
  }
  let restore: () => void
  beforeEach(() => {
    const editor = useEditor.getState()
    const scene = useScene.getState()
    const temporal = useScene.temporal.getState()
    const viewer = useViewer.getState()
    const interaction = useInteractionScope.getState()
    const panels = editorHostPanelRegistry.getSnapshot()
    restore = () => {
      useInteractionScope.setState(interaction)
      useEditor.setState(editor)
      useScene.setState(scene)
      useScene.temporal.setState(temporal)
      useViewer.setState(viewer)
      editorHostPanelRegistry.reset()
      for (const panel of panels) registerEditorHostPanel(panel)
    }
    registerEditorHostPanel(panel)
    useScene.setState({
      installedPlugins: ['test:plugin'],
      nodes: {
        building_house: BuildingNode.parse({
          id: 'building_house',
          children: ['level_lower', 'level_upper'],
        }),
        level_lower: LevelNode.parse({ id: 'level_lower', level: 0, parentId: 'building_house' }),
        level_upper: LevelNode.parse({
          id: 'level_upper',
          level: 1,
          parentId: 'building_house',
          children: ['wall_upper'],
        }),
        wall_upper: WallNode.parse({
          id: 'wall_upper',
          parentId: 'level_upper',
          start: [0, 0],
          end: [4, 0],
          children: [upperWindow.id],
        }),
        window_upper: upperWindow,
      },
    })
    useEditor.setState({
      activeSidebarPanel: 'test:picker',
      mode: 'select',
      phase: 'structure',
      structureLayer: 'elements',
      viewMode: '3d',
      workspaceMode: 'edit',
    })
    useViewer.setState({ levelMode: 'stacked' })
    useViewer.getState().setSelection({ buildingId: 'building_house', levelId: 'level_lower' })
    useInteractionScope.getState().end()
  })
  afterEach(() => restore())

  test('opening a target panel disarms build, paint, delete, pan and marquee', () => {
    const editor = useEditor.getState()
    editor.setFloorplanSelectionTool('marquee')
    for (const mode of ['build', 'material-paint', 'delete', 'pan'] as const) {
      editor.setMode(mode)
      preparePanelTargetSelection(panel)
      expect(useEditor.getState().floorplanSelectionTool).toBe('click')
      expect(isPickingVisibleLevelTarget()).toBe(true)
    }
  })

  test('a live move receives the native cancel before picking a target', () => {
    let cancels = 0
    const onCancel = () => {
      cancels++
      useEditor.getState().setMovingNode(null)
    }
    useEditor.getState().setMovingNode(upperWindow)
    emitter.on('tool:cancel', onCancel)
    try {
      preparePanelTargetSelection(panel)
      expect(cancels).toBe(1)
      expect(useInteractionScope.getState().scope.kind).toBe('idle')
      expect(useScene.getState().nodes[upperWindow.id]).toBe(upperWindow)
    } finally {
      emitter.off('tool:cancel', onCancel)
    }
  })

  test('opening a panel preserves its own draft and honors another draft veto', async () => {
    const restoreRegistry = nodeRegistry._snapshot()
    const tool = 'test:active'
    let vetoes = 0
    try {
      await loadPlugin({
        id: 'test:plugin',
        apiVersion: 1,
        nodes: [
          {
            kind: tool,
            schemaVersion: 1,
            drafting: {
              beforeLeave: () => {
                vetoes++
                return false
              },
            },
          } as AnyNodeDefinition,
        ],
      })
      useEditor.getState().setTool(tool as never)
      useInteractionScope.getState().begin({ kind: 'drafting', tool })
      preparePanelTargetSelection(panel)
      expect(vetoes).toBe(0)
      expect(useEditor.getState().tool).toBe(tool)
      const otherPanel = { ...panel, id: 'test:other', pluginId: undefined }
      registerEditorHostPanel(otherPanel)
      useEditor.getState().setActiveSidebarPanel(otherPanel.id)
      preparePanelTargetSelection(otherPanel)
      expect(vetoes).toBe(1)
      expect(useEditor.getState().tool).toBe(tool)
      expect(useInteractionScope.getState().scope.kind).toBe('drafting')
    } finally {
      restoreRegistry()
    }
  })

  test('a nested upper window can hover without switching floors or selecting anything', () => {
    const before = useViewer.getState().selection
    expect(isNodeOnSelectableLevel(upperWindow)).toBe(true)
    expect(useViewer.getState().selection).toBe(before)
    useViewer.setState({ levelMode: 'exploded' })
    expect(isNodeOnSelectableLevel(upperWindow)).toBe(true)
    useViewer.setState({ levelMode: 'solo' })
    expect(isNodeOnSelectableLevel(upperWindow)).toBe(false)
    useViewer.setState({ levelMode: 'stacked' })
    expect(isNodeOnSelectableLevel({ ...upperWindow, visible: false })).toBe(false)
  })

  test('native enter stops at the upper window, two clicks select it without a move', async () => {
    const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window')
    const previousAct = Object.getOwnPropertyDescriptor(globalThis, 'IS_REACT_ACT_ENVIRONMENT')
    Object.assign(globalThis, { window: new EventTarget(), IS_REACT_ACT_ENVIRONMENT: true })
    let renderer: Awaited<ReturnType<typeof create>> | undefined
    try {
      renderer = await create(createElement(SelectionManager))
      let stops = 0
      const event = {
        node: upperWindow,
        nativeEvent: {},
        stopPropagation: () => stops++,
      } as unknown as WindowEvent
      await act(async () => emitter.emit('window:enter', event))
      expect(stops).toBe(1)
      expect(useViewer.getState().hoveredId).toBe(upperWindow.id)
      expect(useViewer.getState().selection.levelId).toBe('level_lower')
      for (let i = 0; i < 2; i++) {
        await act(async () => emitter.emit('window:click', event))
        expect(useViewer.getState().selection).toMatchObject({
          buildingId: 'building_house',
          levelId: 'level_upper',
          selectedIds: [upperWindow.id],
        })
        expect(useEditor.getState().activeSidebarPanel).toBe('test:picker')
        expect(useInteractionScope.getState().scope.kind).toBe('idle')
      }
      expect(stops).toBe(3)
    } finally {
      await renderer?.unmount()
      if (previousWindow) Object.defineProperty(globalThis, 'window', previousWindow)
      else Reflect.deleteProperty(globalThis, 'window')
      if (previousAct) Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', previousAct)
      else Reflect.deleteProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT')
    }
  })

  test('a blank starter building must not arm the wall tool over a populated home', () => {
    useEditor.setState(DEFAULT_PERSISTED_EDITOR_UI_STATE)
    useScene.setState(({ nodes }) => ({
      rootNodeIds: ['site_lot'],
      nodes: {
        ...nodes,
        site_lot: { id: 'site_lot', type: 'site', children: ['building_empty', 'building_house'] } as never,
        building_empty: BuildingNode.parse({ id: 'building_empty', children: ['level_empty'] }),
        level_empty: LevelNode.parse({ id: 'level_empty', parentId: 'building_empty', level: 0 }),
      },
    }))
    syncEditorSelectionFromCurrentScene()
    expect(useViewer.getState().selection.levelId).toBe('level_upper')
    expect(useEditor.getState().mode).toBe('select')
    useScene.setState(({nodes})=>({nodes:{...nodes,site_lot:{...nodes.site_lot,children:['building_empty']} as never}}))
    syncEditorSelectionFromCurrentScene()
    expect(useEditor.getState().tool).toBe('wall')
    useScene.setState(({nodes})=>({nodes:{...nodes,site_lot:{...nodes.site_lot,children:['building_empty','building_house']} as never}}))
    syncEditorSelectionFromCurrentScene()
    expect(useEditor.getState().mode).toBe('select')
    expect(useViewer.getState().selection.levelId).toBe('level_upper')
  })

  test('ordinary 3D selection can enter another visible building without enabling cross-floor picks', () => {
    useEditor.setState({ activeSidebarPanel: 'site' })
    useScene.setState(({ nodes }) => ({ nodes: {
      ...nodes,
      building_empty: BuildingNode.parse({ id: 'building_empty', children: ['level_empty'] }),
      level_empty: LevelNode.parse({ id: 'level_empty', parentId: 'building_empty', level: 0 }),
    }}))
    useViewer.getState().setSelection({ buildingId: 'building_empty', levelId: 'level_empty' })
    expect(isNodeOnSelectableLevel(upperWindow)).toBe(true)
    useEditor.setState({ mode: 'delete' })
    expect(isNodeOnSelectableLevel(upperWindow)).toBe(false)
    useEditor.setState({ mode: 'select' })
    useViewer.setState({ levelMode: 'solo' })
    expect(isNodeOnSelectableLevel(upperWindow)).toBe(false)
  })

  test('other panels, workspaces and disabled plugins retain the current-floor rule', () => {
    useEditor.setState({ activeSidebarPanel: 'site' })
    expect(isNodeOnSelectableLevel(upperWindow)).toBe(false)
    useEditor.setState({ activeSidebarPanel: 'test:picker', workspaceMode: 'studio' })
    expect(isNodeOnSelectableLevel(upperWindow)).toBe(false)
    useEditor.setState({ workspaceMode: 'edit' })
    useScene.setState({ installedPlugins: [] })
    expect(isNodeOnSelectableLevel(upperWindow)).toBe(false)
  })

  test('draft, paint, delete, build and floorplan tools cannot opt into a panel pick', () => {
    for (const mode of ['material-paint', 'delete', 'build'] as const) {
      useEditor.setState({ mode })
      expect(isNodeOnSelectableLevel(upperWindow)).toBe(false)
    }
    useEditor.setState({ mode: 'select', viewMode: '2d' })
    expect(isPickingVisibleLevelTarget()).toBe(false)
    useEditor.setState({ viewMode: 'split' })
    expect(isPickingVisibleLevelTarget()).toBe(true)
    useInteractionScope.getState().begin({ kind: 'drafting', tool: 'wall' })
    expect(isNodeOnSelectableLevel(upperWindow)).toBe(false)
  })
})

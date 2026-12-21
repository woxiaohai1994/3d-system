import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import { type AnyNodeDefinition, emitter, nodeRegistry, useScene } from '@pascal-app/core'
import { useViewer } from '@pascal-app/viewer'
import useEditor, { normalizePersistedEditorUiState } from './use-editor'
import useInteractionScope from './use-interaction-scope'

function resetToolMode() {
  useEditor.getState().setPhase('structure')
  useEditor.getState().setStructureLayer('elements')
  useEditor.getState().armToolMode({ mode: 'select' })
  useEditor.getState().setActivePaintMaterial(null)
}

beforeEach(resetToolMode)
afterEach(resetToolMode)

describe('ToolMode transition', () => {
  test('a draft can keep its toolbar and phase while the user decides whether to save', () => {
    const original = nodeRegistry.get.bind(nodeRegistry)
    let allowed = false
    const fake = { kind: 'wall', drafting: { beforeLeave: () => allowed } } as AnyNodeDefinition
    const lookup = spyOn(nodeRegistry, 'get').mockImplementation((kind) =>
      kind === 'wall' ? fake : original(kind),
    )
    try {
      const editor = useEditor.getState()
      editor.setTool('wall')
      editor.setMode('pan')
      editor.setTool(null)
      editor.setPhase('furnish')
      editor.armToolMode({ mode: 'build', tool: 'zone' })
      expect(useEditor.getState().tool).toBe('wall')
      expect(useEditor.getState().phase).toBe('structure')
      allowed = true
      editor.setTool(null)
      expect(useEditor.getState().tool).toBeNull()
    } finally {
      lookup.mockRestore()
    }
  })
  test('entering pan cancels the active tool and clears selection while keeping the current floor', () => {
    useEditor.getState().armToolMode({ mode: 'build', tool: 'wall' })
    useInteractionScope.getState().begin({ kind: 'drafting', tool: 'wall' })
    const nodes = useScene.getState().nodes
    const viewer = useViewer.getState()
    const previousSelection = viewer.selection
    viewer.setSelection({
      buildingId: 'building_test',
      levelId: 'level_test',
      zoneId: 'zone_test',
      selectedIds: ['wall_test', 'item_test'],
    })
    viewer.setPreviewSelectedIds(['wall_preview'])
    let cancelled = false
    const cancel = () => {
      cancelled = true
    }
    emitter.on('tool:cancel', cancel)
    try {
      useEditor.getState().armToolMode({ mode: 'pan' })
      expect(cancelled).toBe(true)
      expect(useInteractionScope.getState().scope.kind).toBe('idle')
      expect(useEditor.getState().tool).toBeNull()
      expect(useScene.getState().nodes).toBe(nodes)
      const cleared = useViewer.getState().selection
      expect(cleared).toEqual({
        buildingId: 'building_test',
        levelId: 'level_test',
        zoneId: null,
        selectedIds: [],
      })
      expect(useViewer.getState().previewSelectedIds).toEqual([])
      useEditor.getState().armToolMode({ mode: 'select' })
      expect(useViewer.getState().selection).toBe(cleared)
    } finally {
      emitter.off('tool:cancel', cancel)
      viewer.setSelection(previousSelection)
      viewer.setPreviewSelectedIds(viewer.previewSelectedIds)
    }
  })

  test('entering pan in the site phase deselects the building', () => {
    const viewer = useViewer.getState()
    try {
      useEditor.getState().setPhase('site')
      viewer.setSelection({ buildingId: 'building_test' })
      useEditor.getState().setMode('pan')
      expect(useViewer.getState().selection.buildingId).toBeNull()
    } finally {
      viewer.setSelection(viewer.selection)
      viewer.setPreviewSelectedIds(viewer.previewSelectedIds)
    }
  })

  test('choosing a paint swatch while selected arms material paint', () => {
    useEditor.getState().armToolMode({ mode: 'select' })
    useEditor.getState().armMaterialPaint({
      materialPreset: 'library:test-paint',
      sourceTarget: 'wall',
    })

    expect(useEditor.getState().toolMode).toEqual({ mode: 'material-paint' })
    expect(useEditor.getState().mode).toBe('material-paint')
    expect(useEditor.getState().tool).toBeNull()
    expect(useEditor.getState().activePaintMaterial?.materialPreset).toBe('library:test-paint')
  })

  test('leaving build clears the materialized tool', () => {
    useEditor.getState().armToolMode({ mode: 'build', tool: 'wall' })
    useEditor.getState().armToolMode({ mode: 'select' })

    expect(useEditor.getState().toolMode).toEqual({ mode: 'select' })
    expect(useEditor.getState().mode).toBe('select')
    expect(useEditor.getState().tool).toBeNull()
  })

  test('the setMode compatibility wrapper elects a default build tool', () => {
    useEditor.getState().setMode('build')

    expect(useEditor.getState().toolMode).toEqual({ mode: 'build', tool: 'wall' })
    expect(useEditor.getState().mode).toBe('build')
    expect(useEditor.getState().tool).toBe('wall')
  })

  test('setTool enters build and null exits it', () => {
    useEditor.getState().armToolMode({ mode: 'select' })
    useEditor.getState().setTool('slab')

    expect(useEditor.getState().toolMode).toEqual({ mode: 'build', tool: 'slab' })
    expect(useEditor.getState().mode).toBe('build')
    expect(useEditor.getState().tool).toBe('slab')

    useEditor.getState().setTool(null)
    expect(useEditor.getState().toolMode).toEqual({ mode: 'select' })
    expect(useEditor.getState().tool).toBeNull()
  })
})

describe('persisted ToolMode normalization', () => {
  test('restores navigation across every editor phase and view without reviving a build tool', () => {
    for (const phase of ['site', 'structure', 'furnish'] as const) {
      for (const viewMode of ['2d', '3d', 'split'] as const) {
        const state = normalizePersistedEditorUiState({
          phase,
          viewMode,
          toolMode: { mode: 'pan' },
          mode: 'build',
          tool: 'wall',
        })
        expect(state.mode).toBe('pan')
        expect(state.tool).toBeNull()
        expect(state.viewMode).toBe(viewMode)
        expect(state.phase).toBe(phase)
      }
    }
  })

  test('elects a default for build with a null tool', () => {
    const state = normalizePersistedEditorUiState({
      phase: 'structure',
      toolMode: { mode: 'build', tool: null as never },
      mode: 'select',
      tool: 'slab',
      structureLayer: 'elements',
    })

    expect(state.toolMode).toEqual({ mode: 'build', tool: 'wall' })
    expect(state.mode).toBe('build')
    expect(state.tool).toBe('wall')
  })

  test('clears a persisted tool from a non-build mode', () => {
    const state = normalizePersistedEditorUiState({
      phase: 'structure',
      toolMode: { mode: 'select' },
      mode: 'build',
      tool: 'wall',
      structureLayer: 'elements',
    })

    expect(state.toolMode).toEqual({ mode: 'select' })
    expect(state.mode).toBe('select')
    expect(state.tool).toBeNull()
  })
})

describe('walkthrough owns input until exit', () => {
  for (const mode of [
    'pan',
    'select',
    'build',
    'delete',
    'material-paint',
    'terrain-sculpt',
  ] as const) {
    test(`suspends and restores ${mode} without switching tools mid-walk`, () => {
      const editor = useEditor.getState()
      const viewer = useViewer.getState()
      const previous = useScene.getState().nodes
      editor.setMode(mode)
      const prior = useEditor.getState().toolMode
      viewer.setHoveredId('item_hover')
      viewer.setPreviewSelectedIds(['item_preview'])
      try {
        editor.setFirstPersonMode(true)
        editor.setFirstPersonMode(true)
        editor.setTool('zone')
        editor.setMode('delete')
        expect(useEditor.getState().mode).toBe('select')
        expect(useEditor.getState().tool).toBeNull()
        expect(useInteractionScope.getState().scope.kind).toBe('idle')
        expect(useViewer.getState().hoveredId).toBeNull()
        expect(useViewer.getState().previewSelectedIds).toEqual([])
      } finally {
        editor.setFirstPersonMode(false)
      }
      expect(useEditor.getState().toolMode).toEqual(prior)
      expect(useScene.getState().nodes).toBe(previous)
    })
  }
})

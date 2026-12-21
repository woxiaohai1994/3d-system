// @ts-expect-error — bun:test is provided by the Bun runtime; viewer does not
// include Bun ambient types in its production declaration build.
import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import useViewer, { sceneLightsEnabled } from './use-viewer'

const resetMeasurementPreferences = () => {
  useViewer.setState({
    externalSelectedIds: [],
    projectId: null,
    projectPreferences: {},
    showMeasurements: true,
    unit: 'metric',
    metricNotation: 'meters',
  })
}

beforeEach(resetMeasurementPreferences)
afterEach(resetMeasurementPreferences)

test('clay keeps lights by default, independently of material and depth views', () => {
  const initial = useViewer.getState()
  const enabled = () => sceneLightsEnabled(useViewer.getState())
  try {
    expect(useViewer.getInitialState().keepLightsInClay).toBe(true)
    initial.setModelAppearance('clay')
    expect(enabled()).toBe(true)
    initial.setKeepLightsInClay(false)
    expect(enabled()).toBe(false)
    initial.setModelAppearance('materials')
    expect(enabled()).toBe(true)
    initial.setModelAppearance('depth')
    expect(enabled()).toBe(false)
    initial.setModelAppearance('clay')
    expect(enabled()).toBe(false)
    initial.setKeepLightsInClay(true)
    initial.setModelAppearance('depth')
    expect(enabled()).toBe(false)
    initial.setDepthMode(false)
    expect(enabled()).toBe(true)
    expect(useViewer.getState().textures).toBe(false)
  } finally {
    useViewer.setState(initial)
  }
})

describe('measurement display preferences', () => {
  test('stores global visibility per project and defaults new projects to visible', () => {
    const viewer = useViewer.getState()
    viewer.setProjectId('project-a')
    viewer.setShowMeasurements(false)

    expect(useViewer.getState()).toMatchObject({
      projectId: 'project-a',
      showMeasurements: false,
      projectPreferences: {
        'project-a': { showMeasurements: false },
      },
    })

    useViewer.getState().setProjectId('project-b')
    expect(useViewer.getState().showMeasurements).toBe(true)

    useViewer.getState().setProjectId('project-a')
    expect(useViewer.getState().showMeasurements).toBe(false)
  })

  test('changes display units without changing measurement visibility preferences', () => {
    const viewer = useViewer.getState()
    viewer.setProjectId('project-a')
    viewer.setShowMeasurements(false)
    const preferences = useViewer.getState().projectPreferences

    useViewer.getState().setUnit('imperial')

    expect(useViewer.getState().unit).toBe('imperial')
    expect(useViewer.getState().projectPreferences).toEqual(preferences)
    expect(useViewer.getState().showMeasurements).toBe(false)
  })

  test('selects millimeters as a metric display notation', () => {
    useViewer.getState().setUnit('imperial')
    useViewer.getState().setMetricNotation('millimeters')

    expect(useViewer.getState()).toMatchObject({
      unit: 'metric',
      metricNotation: 'millimeters',
      unitExplicit: true,
    })
  })
})

test('temporary floor section restores both preferences and honours a later manual override', () => {
  const initial = useViewer.getState()
  try {
    initial.setWallMode('translucent')
    initial.setLevelMode('exploded')
    initial.setSectionPreview(true)
    initial.setSectionPreview(true)
    expect(useViewer.getState()).toMatchObject({ levelMode: 'solo', wallMode: 'cutaway' })
    const prefs = useViewer.persist?.getOptions?.().partialize?.(useViewer.getState())
    if (prefs) expect(prefs).toMatchObject({ levelMode: 'exploded', wallMode: 'translucent' })
    initial.setSectionPreview(false)
    expect(useViewer.getState()).toMatchObject({ levelMode: 'exploded', wallMode: 'translucent' })
    initial.setSectionPreview(true)
    initial.setWallMode('down')
    initial.setSectionPreview(false)
    expect(useViewer.getState()).toMatchObject({ levelMode: 'exploded', wallMode: 'down' })
    expect(useViewer.getState().sectionPreview).toBeUndefined()
  } finally {
    useViewer.setState(initial)
  }
})

describe('external selection highlights', () => {
  test('tracks host-owned highlights without changing the local selection', () => {
    const localSelection = useViewer.getState().selection

    useViewer.getState().setExternalSelectedIds(['wall_remote'])

    expect(useViewer.getState().externalSelectedIds).toEqual(['wall_remote'])
    expect(useViewer.getState().selection).toBe(localSelection)
  })
})

describe('unit focus', () => {
  afterEach(() => useViewer.getState().setFocusedUnit(null))

  test('focuses one unit at a time and clears without touching the selection', () => {
    const selection = useViewer.getState().selection

    useViewer.getState().setFocusedUnit('unit_a' as never)
    expect(useViewer.getState().focusedUnitId).toBe('unit_a')

    useViewer.getState().setFocusedUnit('unit_b' as never)
    expect(useViewer.getState().focusedUnitId).toBe('unit_b')

    useViewer.getState().setFocusedUnit(null)
    expect(useViewer.getState().focusedUnitId).toBeNull()
    expect(useViewer.getState().selection).toBe(selection)
  })
})

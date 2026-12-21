import { expect, test } from 'bun:test'
import { useEnvironmentStore } from '@environment/store'
import { SiteNode, useScene } from '@pascal-app/core'
import {
  DEFAULT_SKY_SETTINGS,
  EnvironmentConfigurationSchema,
  exportEnvironmentConfiguration,
} from '@pascal-app/plugin-environment'
import { beginAtmosphereDrag, bindProjectEnvironment } from '../../components/project-environment'
import { legacyEnvironment } from './weather'

test('legacy weather maps to native sky settings without importing surroundings', () => {
  for (const weather of ['clear', 'rain', 'fog', 'snow', 'cloudy'])
    for (const hour of [0, 6, 12, 17.75, 23.9]) {
      const legacy = legacyEnvironment({ weather, hour })!
      const config = EnvironmentConfigurationSchema.parse({
        ...exportEnvironmentConfiguration(),
        ...legacy,
        sky: { ...DEFAULT_SKY_SETTINGS, ...legacy.sky },
      })
      expect(config.sky.timeOfDay).toBe(hour)
      expect(config.weather.snow > 0).toBe(weather === 'snow')
      expect(config.weather.rain > 0).toBe(weather === 'rain')
      expect(config.visibility.surroundings).toBe(false)
    }
})

test('restoring a shared sky creates no edits and manual sky changes undo in one step', () => {
  const initial = useScene.getState()
  const sky = useEnvironmentStore.getState()
  const raf = globalThis.requestAnimationFrame,
    cancel = globalThis.cancelAnimationFrame
  const site = SiteNode.parse({
    metadata: { legacySky: { hour: 21, weather: 'snow' } },
    polygon: {
      type: 'polygon',
      points: [
        [0, 0],
        [50, 0],
        [50, 50],
        [0, 50],
      ],
    },
  })
  let stop: (() => void) | undefined
  try {
    globalThis.requestAnimationFrame = (cb) => {
      cb(0)
      return 0
    }
    globalThis.cancelAnimationFrame = () => {}
    useScene.setState({ nodes: { [site.id]: site }, rootNodeIds: [site.id], readOnly: false })
    const history = useScene.temporal.getState()
    history.resume()
    history.clear()
    stop = bindProjectEnvironment(site.id)
    const current = useEnvironmentStore.getState
    const snapshot = () => useScene.getState().nodes[site.id]?.metadata.environment
    expect(current().skySettings.timeOfDay).toBe(21)
    expect(current().environmentEnabled).toBe(true)
    expect(useScene.temporal.getState().pastStates).toHaveLength(0)
    const frontages = current().frontageContexts
    sky.setSkyMotion(false)
    sky.setSkySettings({ timeOfDay: 5 })
    expect(current().frontageContexts).toBe(frontages)
    expect(current().skyMotion).toBe(false)
    expect(snapshot()).toMatchObject({ configuration: { sky: { timeOfDay: 5 } } })
    history.undo()
    expect(current().skySettings.timeOfDay).toBe(21)
    history.redo()
    expect(current().skySettings.timeOfDay).toBe(5)
    sky.setSkyPlaying(true)
    useEnvironmentStore.setState({ skySettings: { ...current().skySettings, timeOfDay: 12 } })
    expect(snapshot()).toMatchObject({ configuration: { sky: { timeOfDay: 5 } } })
    sky.setSkyPlaying(false)
    expect(snapshot()).toMatchObject({ configuration: { sky: { timeOfDay: 12 } } })
    sky.setEnvironmentEnabled(false)
    expect(snapshot()).toMatchObject({ enabled: false })

    // Old projects can have the sky checked while the entire environment is off.
    history.clear()
    sky.setSkySettings({ timeOfDay: 2 + 20 / 60 }, 'edit')
    expect(current().environmentEnabled).toBe(true)
    expect(current().skySettings.timeOfDay).toBeCloseTo(2 + 20 / 60)
    expect(snapshot()).toMatchObject({
      enabled: true,
      configuration: { visibility: { surroundings: false } },
    })
    expect(useScene.temporal.getState().pastStates).toHaveLength(1)
    history.undo()
    expect(current().environmentEnabled).toBe(false)
    expect(current().skySettings.timeOfDay).toBe(12)
    history.redo()
    expect(current().environmentEnabled).toBe(true)
    expect(current().skySettings.timeOfDay).toBeCloseTo(2 + 20 / 60)
    stop()
    stop = bindProjectEnvironment(site.id)
    expect(current().environmentEnabled).toBe(true)
    expect(current().skySettings.timeOfDay).toBeCloseTo(2 + 20 / 60)
    sky.setEnvironmentEnabled(false)
    history.clear()
    useEnvironmentStore.setState({ skyScrubbing: true })
    for (const timeOfDay of [23, 0, 1, 2]) sky.setSkySettings({ timeOfDay }, 'edit')
    expect(current().skySettings.timeOfDay).toBe(2)
    expect(snapshot()).toMatchObject({ enabled: false })
    expect(useScene.temporal.getState().pastStates).toHaveLength(0)
    useEnvironmentStore.setState({ skyScrubbing: false })
    expect(snapshot()).toMatchObject({ enabled: true, configuration: { sky: { timeOfDay: 2 } } })
    expect(useScene.temporal.getState().pastStates).toHaveLength(1)
    history.undo()
    expect(current().skySettings.timeOfDay).toBeCloseTo(2 + 20 / 60)
    expect(current().environmentEnabled).toBe(false)
    history.clear()
    const oldExposure = current().skySettings.exposureCompensation
    const preview = beginAtmosphereDrag(site.id)!
    for (const exposureCompensation of [1, 1.5, 2])
      sky.setSkySettings({ exposureCompensation }, 'edit')
    expect(current().skySettings.exposureCompensation).toBe(2)
    expect(snapshot()).toMatchObject({ enabled: false })
    expect(useScene.temporal.getState().pastStates).toHaveLength(0)
    preview(true)
    expect(snapshot()).toMatchObject({ configuration: { sky: { exposureCompensation: 2 } } })
    expect(useScene.temporal.getState().pastStates).toHaveLength(1)
    history.undo()
    expect(current().skySettings.exposureCompensation).toBe(oldExposure)
    const cancelDrag = beginAtmosphereDrag(site.id)!
    sky.setWeatherSettings({ rain: 0.4 }, 'edit')
    cancelDrag(false)
    expect(current().weatherSettings.rain).toBe(0)
    expect(current().environmentEnabled).toBe(false)
    expect(useScene.temporal.getState().pastStates).toHaveLength(0)
    sky.setWeatherSettings({ rain: 0.7, snow: 0 }, 'edit')
    expect(snapshot()).toMatchObject({ enabled: true, configuration: { weather: { rain: 0.7 } } })
    history.undo()
    expect(current().environmentEnabled).toBe(false)
    expect(current().weatherSettings.rain).toBe(0)
  } finally {
    stop?.()
    useEnvironmentStore.setState(sky)
    useScene.setState(initial)
    useScene.temporal.getState().clear()
    globalThis.requestAnimationFrame = raf
    globalThis.cancelAnimationFrame = cancel
  }
})

test('only editing or starting the day clock activates a disabled environment', () => {
  const initial = useEnvironmentStore.getState()
  const get = useEnvironmentStore.getState
  try {
    initial.setEnvironmentEnabled(false)
    initial.setSkySettings({ timeOfDay: 2 + 20 / 60, sunMode: 'time' })
    initial.setSkyEnabled(true)
    initial.setWeatherSettings({ rain: 0, snow: 0 })
    initial.setActiveSection('atmosphere')
    expect(get().environmentEnabled).toBe(false)
    initial.setSkyPlaying(true)
    expect(get()).toMatchObject({ environmentEnabled: true, skyPlaying: true })
    initial.setEnvironmentEnabled(false)
    expect(get().skyPlaying).toBe(false)
    initial.setSkyEnabled(false, 'edit')
    initial.setSkyPlaying(true)
    expect(get().environmentEnabled).toBe(false)
    initial.setWeatherSettings({ snow: 0.65 }, 'edit')
    expect(get()).toMatchObject({ environmentEnabled: true, skyEnabled: false })
    initial.setEnvironmentEnabled(false)
    initial.setSkyEnabled(true, 'edit')
    expect(get()).toMatchObject({ environmentEnabled: true, skyEnabled: true })
  } finally {
    useEnvironmentStore.setState(initial)
  }
})

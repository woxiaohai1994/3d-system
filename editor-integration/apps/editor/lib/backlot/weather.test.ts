import { expect, test } from 'bun:test'
import { useEnvironmentStore } from '@environment/store'
import { SiteNode, useScene } from '@pascal-app/core'
import {
  DEFAULT_SKY_SETTINGS,
  EnvironmentConfigurationSchema,
  exportEnvironmentConfiguration,
} from '@pascal-app/plugin-environment'
import { bindProjectEnvironment } from '../../components/project-environment'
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
    sky.setSkySettings({ timeOfDay: 5 })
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
  } finally {
    stop?.()
    useEnvironmentStore.setState(sky)
    useScene.setState(initial)
    useScene.temporal.getState().clear()
    globalThis.requestAnimationFrame = raf
    globalThis.cancelAnimationFrame = cancel
  }
})

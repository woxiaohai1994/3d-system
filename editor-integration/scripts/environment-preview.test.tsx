import { expect, test } from 'bun:test'
import { sampleScenePlayback } from '@pascal-app/core'
import { useViewer } from '@pascal-app/viewer'
import { create } from '@react-three/test-renderer'
import AtmosphereLayer from '../node_modules/@pascal-app/plugin-environment/src/atmosphere/layer'
import type { SkyProvider } from '../node_modules/@pascal-app/plugin-environment/src/atmosphere/sky-provider'
import { useEnvironmentStore } from '../node_modules/@pascal-app/plugin-environment/src/store'
import { SURROUNDINGS_NIGHT_FACTOR } from '../node_modules/@pascal-app/plugin-environment/src/surroundings/night-lighting'

test('the clock crosses dusk and midnight without persisting intermediate times', async () => {
  const previous = useEnvironmentStore.getState()
  const night = SURROUNDINGS_NIGHT_FACTOR.value
  const exporting = useViewer.getState().isExporting
  let sky!: SkyProvider
  function Capture({ source }: { source: SkyProvider }) {
    sky = source
    return null
  }
  const target = 2 + 20 / 60
  const height = (hour: number) => Math.cos(((hour - 12) * Math.PI) / 12) * Math.sqrt(0.75)
  useEnvironmentStore.setState({
    skyEnabled: true,
    skyMotion: false,
    skyPlaying: false,
    skySettings: { ...previous.skySettings, timeOfDay: target, sunMode: 'time' },
  })
  const renderer = await create(<AtmosphereLayer atmosphereComponent={Capture} initialHour={15} />)
  const time = (timeOfDay: number) => previous.setSkySettings({ timeOfDay })
  const frames = (count: number) => renderer.advanceFrames(count, 0.05)
  try {
    expect(sky.sunDirection.y).toBeCloseTo(height(15))
    await renderer.advanceFrames(1, 4)
    expect(sky.sunDirection.y).toBeGreaterThan(0)
    const values = []
    for (let i = 0; i < 24; i++) {
      await frames(1)
      values.push(sky.sunDirection.y)
      expect(useEnvironmentStore.getState().skySettings.timeOfDay).toBeCloseTo(target)
    }
    expect(values.filter((y) => Math.abs(y) < 0.2).length).toBeGreaterThan(3)
    expect(Math.min(...values)).toBeLessThan(-0.85)
    expect(sky.sunDirection.y).toBeCloseTo(height(target))
    expect(SURROUNDINGS_NIGHT_FACTOR.value).toBe(1)

    time(target + 12)
    sampleScenePlayback(null)
    await frames(10)
    expect(Math.abs(sky.sunDirection.y)).toBeLessThan(0.3)
    const before = sky.sunDirection.clone()
    time(23)
    await frames(1)
    expect(sky.sunDirection.distanceTo(before)).toBeLessThan(0.1)
    await frames(25)
    expect(sky.sunDirection.y).toBeCloseTo(height(23))
    time(1)
    await frames(3)
    expect(sky.sunDirection.y).toBeLessThan(-0.86)
    await frames(8)
    expect(sky.sunDirection.y).toBeCloseTo(height(1))

    time(13)
    await frames(2)
    sampleScenePlayback(2)
    expect(sky.sunDirection.y).toBeCloseTo(height(13))
    sampleScenePlayback(null)
    await frames(1)
    expect(sky.sunDirection.y).toBeCloseTo(height(13))
    useEnvironmentStore.setState({ skyScrubbing: true })
    time(1)
    await frames(1)
    expect(sky.sunDirection.y).toBeCloseTo(height(1))
    useEnvironmentStore.setState({ skyScrubbing: false })
    time(12)
    await frames(1)
    useViewer.setState({ isExporting: true })
    await frames(1)
    expect(sky.sunDirection.y).toBeCloseTo(height(12))
    expect(SURROUNDINGS_NIGHT_FACTOR.value).toBe(0)
  } finally {
    sampleScenePlayback(null)
    await renderer.unmount()
    useViewer.setState({ isExporting: exporting })
    useEnvironmentStore.setState(previous)
    SURROUNDINGS_NIGHT_FACTOR.value = night
  }
})

'use client'
import { WeatherSurfaces } from '@environment/atmosphere/weather-surfaces'
import { useEnvironmentStore } from '@environment/store'
import { useScene } from '@pascal-app/core'
import { useSceneAtmosphere, useViewer } from '@pascal-app/viewer'
import { useFrame, useThree } from '@react-three/fiber'
import { useEffect } from 'react'
import { lightingFromSun } from '@/lib/backlot/weather'
import { IndoorLighting } from './indoor-lighting'
import { useOptics } from './environment-advanced'

// Sample the native sky after its time/manual/recording updates. Never change the user's theme.
export default function SceneLighting() {
  const sky = useSceneAtmosphere()
  const gl = useThree((s) => s.gl)
  useEffect(() => {
    useOptics.setState({
      hdr: !!(gl as unknown as { backend?: { isWebGPUBackend: boolean } }).backend?.isWebGPUBackend,
    })
  }, [gl])
  const cover = useScene((s) => Number(s.nodes[s.rootNodeIds[0]!]?.metadata.snowCover) || 0)
  const dry = useEnvironmentStore(
    (s) => s.environmentEnabled && !s.weatherSettings.rain && !s.weatherSettings.snow,
  )
  useFrame(() => {
    if (sky) {
      const state = useEnvironmentStore.getState()
      const weather = state.weatherSettings
      sky.precipitation = weather
      sky.stationary =
        !state.skyMotion &&
        !state.skyPlaying &&
        !state.skyScrubbing &&
        !weather.rain &&
        !weather.snow &&
        !weather.storm
    }
    const lightingTheme = sky ? lightingFromSun(sky.sunDirection.y) : null
    if (useViewer.getState().lightingTheme !== lightingTheme) useViewer.setState({ lightingTheme })
  }, -1.5)
  useEffect(
    () => () => {
      useViewer.setState({ lightingTheme: null })
    },
    [],
  )
  return (
    <>
      <IndoorLighting />
      {sky && dry && cover > 0 ? <WeatherSurfaces rain={0} snow={Math.min(1, cover)} /> : null}
    </>
  )
}

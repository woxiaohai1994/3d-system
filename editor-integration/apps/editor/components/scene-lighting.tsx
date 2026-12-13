'use client'
import { WeatherSurfaces } from '@environment/atmosphere/weather-surfaces'
import { useEnvironmentStore } from '@environment/store'
import { useScene } from '@pascal-app/core'
import { useSceneAtmosphere, useViewer } from '@pascal-app/viewer'
import { useFrame } from '@react-three/fiber'
import { useEffect } from 'react'
import { lightingFromSun } from '@/lib/backlot/weather'

// Sample the native sky after its time/manual/recording updates. Never change the user's theme.
export default function SceneLighting() {
  const sky = useSceneAtmosphere()
  const cover = useScene((s) => Number(s.nodes[s.rootNodeIds[0]!]?.metadata.snowCover) || 0)
  const dry = useEnvironmentStore(
    (s) => s.environmentEnabled && !s.weatherSettings.rain && !s.weatherSettings.snow,
  )
  useFrame(() => {
    const lightingTheme = sky ? lightingFromSun(sky.sunDirection.y) : null
    if (useViewer.getState().lightingTheme !== lightingTheme) useViewer.setState({ lightingTheme })
  }, -1.5)
  useEffect(
    () => () => {
      useViewer.setState({ lightingTheme: null })
    },
    [],
  )
  return sky && dry && cover > 0 ? <WeatherSurfaces rain={0} snow={Math.min(1, cover)} /> : null
}

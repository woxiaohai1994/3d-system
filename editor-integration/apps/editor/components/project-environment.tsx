'use client'
import { useEnvironmentStore } from '@environment/store'
import { getScenePlaybackTime, useScene } from '@pascal-app/core'
import {
  DEFAULT_SKY_SETTINGS,
  EnvironmentConfigurationSchema,
  exportEnvironmentConfiguration,
  importEnvironmentConfiguration,
} from '@pascal-app/plugin-environment'
import { useEffect } from 'react'
import { legacyEnvironment } from '@/lib/backlot/weather'

function snapshot() {
  return {
    enabled: useEnvironmentStore.getState().environmentEnabled,
    configuration: exportEnvironmentConfiguration(),
  }
}

// Native configuration excludes the enable switch. Keep it beside the snapshot in the
// site, so undo, remote updates and reopening an old scene restore the same lighting.
export function bindProjectEnvironment(id: string) {
  const initial = snapshot()
  let applying = false
  let current = initial
  const site = () => {
    const scene = useScene.getState()
    const n = scene.nodes[scene.rootNodeIds[0]!]
    return n?.id === id && n.type === 'site' ? n : undefined
  }
  function restore() {
    const metadata = site()?.metadata
    if (!metadata) return
    const stored = metadata.environment as
      | { enabled?: boolean; configuration?: unknown }
      | undefined
    const saved = EnvironmentConfigurationSchema.safeParse(stored?.configuration)
    const legacy = legacyEnvironment(metadata.legacySky)
    const baseline = useEnvironmentStore.getInitialState()
    const next =
      saved.success && typeof stored?.enabled === 'boolean'
        ? { configuration: saved.data, enabled: stored.enabled }
        : legacy
          ? {
              enabled: true,
              configuration: {
                ...initial.configuration,
                preset: baseline.surroundingsPreset,
                seed: baseline.surroundingsSeed,
                frontages: {},
                ...legacy,
                sky: { ...DEFAULT_SKY_SETTINGS, ...legacy.sky },
              },
            }
          : initial
    if (JSON.stringify(next) === JSON.stringify(current)) return
    applying = true
    try {
      importEnvironmentConfiguration(next.configuration)
      useEnvironmentStore.getState().setEnvironmentEnabled(next.enabled)
      current = snapshot()
    } finally {
      applying = false
    }
  }
  restore()
  const offScene = useScene.subscribe((s, p) => {
    const n = s.nodes[s.rootNodeIds[0]!],
      old = p.nodes[p.rootNodeIds[0]!]
    if (
      n?.id === id &&
      (n.metadata.environment !== old?.metadata.environment ||
        n.metadata.legacySky !== old?.metadata.legacySky)
    )
      restore()
  })
  const offEnvironment = useEnvironmentStore.subscribe((s, prev) => {
    const target = site()
    if (
      !target ||
      applying ||
      s.skyPlaying ||
      getScenePlaybackTime() !== null ||
      useScene.getState().readOnly
    )
      return
    if (
      s.environmentEnabled === prev.environmentEnabled &&
      s.skySettings === prev.skySettings &&
      s.weatherSettings === prev.weatherSettings &&
      s.skyEnabled === prev.skyEnabled &&
      s.surroundingsEnabled === prev.surroundingsEnabled &&
      s.surroundingsSeed === prev.surroundingsSeed &&
      s.surroundingsPreset === prev.surroundingsPreset &&
      s.frontageContexts === prev.frontageContexts &&
      s.skyPlaying === prev.skyPlaying
    )
      return
    const next = snapshot()
    if (JSON.stringify(current) === JSON.stringify(next)) return
    current = next
    const { legacySky, ...metadata } = target.metadata
    useScene.getState().updateNode(target.id, { metadata: { ...metadata, environment: current } })
  })
  return () => {
    offScene()
    offEnvironment()
    // The native sidecar restores sky and weather, but has no master switch.
    useEnvironmentStore.getState().setEnvironmentEnabled(initial.enabled)
  }
}
export function ProjectEnvironment() {
  const id = useScene((s) => s.rootNodeIds[0])
  useEffect(() => {
    if (id) return bindProjectEnvironment(id)
  }, [id])
  return null
}

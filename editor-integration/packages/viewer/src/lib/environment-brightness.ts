import { useLiveNodeOverrides, useScene } from '@pascal-app/core'

export const MAX_ENVIRONMENT_BRIGHTNESS = 10

export function normalizeEnvironmentBrightness(value: unknown) {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.min(MAX_ENVIRONMENT_BRIGHTNESS, Math.max(0, value))
    : 1
}

export function getEnvironmentBrightness() {
  const { nodes, rootNodeIds } = useScene.getState()
  const site = nodes[rootNodeIds[0]!]
  if (site?.type !== 'site') return 1
  return normalizeEnvironmentBrightness(
    useLiveNodeOverrides.getState().get(site.id)?.environmentBrightness ??
      site.metadata.environmentBrightness,
  )
}

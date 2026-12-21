import { useScene } from '@pascal-app/core'
import type { SceneSurfaceQueryOptions } from '@pascal-app/editor/surfaces'
import { useViewer } from '@pascal-app/viewer'
import { isStringLight, type LightSettings } from './schema'

// Picking and placement share one exclusion list per immutable scene snapshot.
// Include hidden and draft lights too. They must never act as mounting surfaces.
const exclusions = new WeakMap<object, string[]>()

export function lightExclusionIds() {
  const nodes = useScene.getState().nodes
  const cached = exclusions.get(nodes)
  if (cached) return cached
  const ids = Object.values(nodes)
    .filter(isStringLight)
    .map((node) => node.id)
  exclusions.set(nodes, ids)
  return ids
}

export function lightSurfaceScope(
  settings: Pick<LightSettings, 'surfaceTargets'>,
  levelId?: string | null,
): SceneSurfaceQueryOptions {
  return {
    targetIds: settings.surfaceTargets?.length ? settings.surfaceTargets : undefined,
    excludeIds: lightExclusionIds(),
    levelId:
      levelId ??
      (useViewer.getState().levelMode === 'solo'
        ? useViewer.getState().selection.levelId
        : undefined),
  }
}

import { useInteractive, useScene } from '@pascal-app/core'
import { useMemo } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { hasDrops, layoutDependencies } from './drop-path'
import type { StringLightNode } from './schema'

export function useLightEnvironment(node?: StringLightNode) {
  // Drops follow the terrain, not a site's camera, clock or lighting metadata.
  const terrain = useScene((s) => {
    const site = s.nodes[s.rootNodeIds[0]!]
    return node && hasDrops(node) && site?.type === 'site' ? site.terrain : undefined
  })
  const dependencies = useScene(
    useShallow((s) =>
      node ? layoutDependencies(node, s.nodes).filter((n) => n.type !== 'site') : [],
    ),
  )
  const openings = useMemo(
    () => dependencies.filter((n) => n.type === 'door' || n.type === 'window'),
    [dependencies],
  )
  const poses = useInteractive(
    useShallow((s) => openings.map((n) => (n.type === 'door' ? s.doors[n.id] : s.windows[n.id]))),
  )
  return useMemo(() => [dependencies, poses, terrain], [dependencies, poses, terrain])
}

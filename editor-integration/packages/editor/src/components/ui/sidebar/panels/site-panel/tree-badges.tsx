import {
  type AnyNode,
  type AnyNodeId,
  getInspectorExtensions,
  type InspectorExtension,
  nodeRegistry,
  useRegistryVersion,
  useScene,
} from '@pascal-app/core'
import {
  type ComponentType,
  createContext,
  lazy,
  memo,
  type ReactNode,
  Suspense,
  type SyntheticEvent,
  useContext,
  useMemo,
} from 'react'
import { registeredDraftingConfig } from '../../../../../lib/interaction/registered-drafting'
import useInteractionScope from '../../../../../store/use-interaction-scope'
import { ErrorBoundary } from '../../../primitives/error-boundary'

type Badge = {
  id: string
  kinds: Set<string>
  visible: InspectorExtension['treeBadgeVisible']
  Component: ComponentType<{ node: AnyNode }>
}
const TreeBadges = createContext<Badge[] | null>(null)

// Resolve once per registry/install change. This walks registered kinds, never scene nodes.
export function collectTreeBadges(installedPlugins: readonly string[]): Badge[] {
  const byId = new Map<string, Badge>()
  for (const [kind] of nodeRegistry.entries()) {
    for (const extension of getInspectorExtensions(kind)) {
      const { id, pluginId, treeBadge, treeBadgeVisible } = extension
      if (!treeBadge || (pluginId && !installedPlugins.includes(pluginId))) continue
      let badge = byId.get(id)
      if (!badge) {
        badge = {
          id,
          kinds: new Set(),
          visible: treeBadgeVisible,
          Component: lazy(treeBadge) as unknown as Badge['Component'],
        }
        byId.set(id, badge)
      }
      badge.kinds.add(kind)
    }
  }
  return Array.from(byId.values())
}

export function SiteTree({ children }: { children: ReactNode }) {
  const installedPlugins = useScene((s) => s.installedPlugins)
  const version = useRegistryVersion()
  const badges = useMemo(() => {
    void version
    return collectTreeBadges(installedPlugins)
  }, [installedPlugins, version])
  const locked = useInteractionScope((s) => registeredDraftingConfig(s.scope)?.exclusive === true)
  // Unmount badges (including portalled menus) while the draft owns scene edits.
  return (
    <TreeBadges.Provider value={locked || !badges.length ? null : badges}>
      <div className="flex h-full flex-col" inert={locked || undefined}>
        {children}
      </div>
    </TreeBadges.Provider>
  )
}

function stopRowAction(event: SyntheticEvent) {
  event.stopPropagation()
}

const NodeBadge = memo(function NodeBadge({ badge, nodeId }: { badge: Badge; nodeId: AnyNodeId }) {
  const node = useScene((s) => {
    const host = s.nodes[nodeId]
    if (!host || !badge.kinds.has(host.type) || badge.visible?.(host, s.nodes) === false) return null
    return host
  })
  if (!node) return null
  return (
    <div
      className="flex shrink-0 items-center empty:hidden"
      onClick={stopRowAction}
      onDoubleClick={stopRowAction}
      onPointerDown={stopRowAction}
    >
      <ErrorBoundary fallback={<></>}>
        <Suspense fallback={null}>
          <badge.Component node={node} />
        </Suspense>
      </ErrorBoundary>
    </div>
  )
})

export function TreeNodeBadges({ nodeId }: { nodeId: AnyNodeId }) {
  const badges = useContext(TreeBadges)
  return badges?.map((badge) => <NodeBadge badge={badge} key={badge.id} nodeId={nodeId} />) ?? null
}

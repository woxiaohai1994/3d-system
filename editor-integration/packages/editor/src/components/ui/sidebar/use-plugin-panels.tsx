'use client'

import { Icon } from '@iconify/react'
import { type IconRef, useScene } from '@pascal-app/core'
import { Plus } from 'lucide-react'
import {
  type ComponentType,
  lazy,
  type ReactNode,
  Suspense,
  useEffect,
  useMemo,
  useSyncExternalStore,
} from 'react'
import { I18nText, useI18n } from '../../../i18n'
import {
  type EditorHostPanel,
  editorHostPanelRegistry,
  managedPluginIds,
  showsPluginManager,
} from '../../../lib/plugin-panels'
import { preloadedComponent } from '../../../lib/preloaded-component'
import { preparePanelTargetSelection } from '../../../lib/selection-routing'
import useEditor from '../../../store/use-editor'
import { ErrorBoundary } from '../primitives/error-boundary'
import type { ExtraPanel } from './icon-rail'
import { PluginsPanel } from './panels/plugins-panel'

const pluginsManagerPanel: ExtraPanel = {
  id: 'plugins',
  label: 'Plugins',
  icon: <Plus className="h-5 w-5" />,
  component: PluginsPanel,
}

/** Resolve a plugin's {@link IconRef} into a rail-sized React node. Mirrors the
 * inspector's `renderIcon`, sized for the 24px icon-rail button. */
function renderIconRef(ref: IconRef): ReactNode {
  if (ref.kind === 'url') {
    return <img alt="" className="h-5 w-5 object-contain" src={ref.src} />
  }
  if (ref.kind === 'iconify') {
    return <Icon height={20} icon={ref.name} width={20} />
  }
  if (ref.kind === 'svg') {
    return (
      <svg height={20} viewBox={ref.viewBox} width={20}>
        <path d={ref.path} fill="currentColor" />
      </svg>
    )
  }
  const LazyIcon = lazy(ref.module)
  return (
    <Suspense fallback={null}>
      <LazyIcon />
    </Suspense>
  )
}

function PluginPanelCrashed({ label }: { label: string }) {
  const { t, label: translateLabel } = useI18n()
  return (
    <div className="flex flex-col gap-2 p-4 text-sm">
      <p className="font-medium text-sidebar-foreground">
        {t('Plugin {name} crashed', { name: translateLabel(label) })}
      </p>
      <p className="text-sidebar-foreground/50 text-xs">
        {t(
          'This panel hit an error and was unloaded for this session. The rest of the editor is unaffected — reload to try again.',
        )}
      </p>
    </div>
  )
}

// Keep a stable component per registered panel. Two panels can share a loader
// while declaring different selection behavior.
const wrappedPanelCache = new WeakMap<EditorHostPanel, ComponentType>()

function resolvePanelComponent(panel: EditorHostPanel): ComponentType {
  const cached = wrappedPanelCache.get(panel)
  if (cached) return cached
  const Lazy = lazy(panel.component)
  const Wrapped: ComponentType = () => {
    const Panel = useMemo(() => preloadedComponent(panel.component) ?? Lazy, [])
    useEffect(() => preparePanelTargetSelection(panel), [])
    return (
      <ErrorBoundary fallback={<PluginPanelCrashed label={panel.label} />}>
        <Suspense
          fallback={
            <div className="p-4 text-sidebar-foreground/50 text-sm">
              <I18nText message="Loading…" />
            </div>
          }
        >
          <Panel />
        </Suspense>
      </ErrorBoundary>
    )
  }
  Wrapped.displayName = `PluginPanel(${panel.id})`
  wrappedPanelCache.set(panel, Wrapped)
  return Wrapped
}

/**
 * Merge host-registered panels (from the observable {@link editorHostPanelRegistry})
 * with the host's `extraPanels`, returning the combined list the icon rail and
 * panel-content area render. Host panels keep their leading order and win on id
 * collisions. Subscribes to the registry so a panel that registers after the
 * first render makes the rail re-render.
 *
 * Panels are filtered by the current workspace: a panel surfaces only in the
 * workspaces it declares (`EditorHostPanel.workspaces`, default `['edit']`), so an
 * authoring panel like Nature doesn't ride into the studio rail.
 */
export function useHostPanels(hostPanels?: ExtraPanel[]): ExtraPanel[] {
  const registered = useSyncExternalStore(
    editorHostPanelRegistry.subscribe,
    editorHostPanelRegistry.getSnapshot,
    editorHostPanelRegistry.getSnapshot,
  )
  const workspaceMode = useEditor((s) => s.workspaceMode)
  const installedPlugins = useScene((s) => s.installedPlugins)
  const readOnly = useScene((s) => s.readOnly)
  const hostIds = new Set(hostPanels?.map((p) => p.id))

  useEffect(() => {
    const scene = useScene.getState()
    if (scene.hasExplicitPluginInstallState) return
    const defaults = editorHostPanelRegistry.getDefaultInstalledPluginIds()
    if (defaults.every((pluginId) => scene.installedPlugins.includes(pluginId))) return
    scene.setInstalledPlugins([...scene.installedPlugins, ...defaults], { explicit: false })
  }, [registered])

  const fromRegistry = registered
    .filter(
      (p) =>
        !hostIds.has(p.id) &&
        (p.workspaces ?? ['edit']).includes(workspaceMode) &&
        (!p.pluginId || installedPlugins.includes(p.pluginId)),
    )
    .map(
      (p): ExtraPanel => ({
        id: p.id,
        label: p.label,
        icon: renderIconRef(p.icon),
        component: resolvePanelComponent(p),
        pluginId: p.pluginId,
      }),
    )
  // The manager tab is the one panel the editor contributes itself, so it is
  // also the one that can be alone in the rail — see `showsPluginManager`.
  const manager =
    !hostIds.has(pluginsManagerPanel.id) &&
    showsPluginManager({
      managedPluginCount: managedPluginIds(registered).length,
      readOnly,
      workspaceMode,
    })
      ? [pluginsManagerPanel]
      : []
  return [...(hostPanels ?? []), ...fromRegistry, ...manager]
}

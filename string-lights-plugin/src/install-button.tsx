'use client'
import { type AnyNodeId, useScene } from '@pascal-app/core'
import {
  preloadRegistryToolModules,
  useEditor,
  useInteractionScope,
  useSidebarStore,
} from '@pascal-app/editor'
import { useViewer } from '@pascal-app/viewer'
import { useEffect } from 'react'
import { Lightbulb } from 'lucide-react'
import { useText } from './controls'
import { startSelection } from './host-install'
import { mountKind } from './quick-layout'
import { LIGHT_KIND, PLUGIN_ID } from './schema'
import { useLightDraft } from './store'

export function warmLightingPanel() {
  void preloadRegistryToolModules(LIGHT_KIND, PLUGIN_ID + ':panel')
}
export default function InstallButton() {
  const t = useText()
  const selection = useViewer((v) => v.selection)
  const idle = useInteractionScope((s) => s.scope.kind === 'idle')
  const ids = selection.selectedIds.length
    ? selection.selectedIds
    : selection.buildingId && !selection.levelId
      ? [selection.buildingId]
      : []
  const supported = useScene(
    (s) =>
      !!ids.length &&
      ids.every((id) => {
        const n = s.nodes[id as AnyNodeId]
        return n && n.visible && (n.type === 'building' || n.type === 'item' || !!mountKind(n))
      }),
  )
  useEffect(() => {
    if (idle && supported) warmLightingPanel()
  }, [idle, supported])
  if (!idle || !supported) return null
  const label = t('加灯串', 'Add string lights')
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      data-add-lights=""
      onPointerEnter={warmLightingPanel}
      onFocus={warmLightingPanel}
      className="tooltip-trigger rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
      onClick={(event) => {
        event.stopPropagation()
        try {
          startSelection(ids)
        } catch (e) {
          useEditor.getState().setActiveSidebarPanel(PLUGIN_ID + ':panel')
          useSidebarStore.getState().setIsCollapsed(false)
          useLightDraft.setState({ error: e instanceof Error ? e.message : String(e) })
        }
      }}
    >
      <Lightbulb size={16} />
    </button>
  )
}

'use client'

import { type AnyNode, useScene } from '@pascal-app/core'
import { useEditor, useInteractionScope, useSidebarStore } from '@pascal-app/editor'
import { useI18n } from '@pascal-app/editor/i18n'
import { useViewer } from '@pascal-app/viewer'
import { PencilLine, Plus } from 'lucide-react'
import { useState } from 'react'
import { startHostInstall } from './host-install'
import { installedLights } from './installed'
import { InstalledLights } from './installed-lights'
import { readLightZones } from './light-zones'
import { mountKind } from './quick-layout'
import { LIGHT_KIND, PLUGIN_ID } from './schema'
import { ZoneButtons } from './zone-controls'

export default function InstalledInspector({ node }: { node?: AnyNode }) {
  const disabled = useScene((s) => s.readOnly)
  const editing = useInteractionScope((s) => s.scope.kind !== 'idle')
  const drawing = useEditor((s) => s.tool === LIGHT_KIND)
  const hasLights = useScene((s) => node && installedLights(s.nodes).byHost.has(node.id))
  const { locale } = useI18n()
  const [error, setError] = useState<{ host: string; text: string }>()
  const automatic = useViewer(() => mountKind(node))
  if (!node) return null
  const zh = locale === 'zh-CN'
  return (
    <fieldset disabled={disabled || editing || drawing} className="min-w-0 space-y-2">
      <InstalledLights hostId={node.id} />
      {readLightZones(node).length ? (
        <ZoneButtons
          host={node}
          onError={(text) => setError(text ? { host: node.id, text } : undefined)}
        />
      ) : (
        <button
          type="button"
          className="flex h-9 w-full items-center justify-center gap-1.5 rounded-lg bg-violet-500/15 text-xs font-medium hover:bg-violet-500/25 disabled:opacity-50"
          onClick={() => {
            setError(undefined)
            if (!automatic) {
              useEditor.getState().setActiveSidebarPanel(`${PLUGIN_ID}:panel`)
              useSidebarStore.getState().setIsCollapsed(false)
              return
            }
            try {
              startHostInstall(node.id)
            } catch (e) {
              setError({ host: node.id, text: e instanceof Error ? e.message : String(e) })
            }
          }}
        >
          {automatic ? <Plus className="size-3.5" /> : <PencilLine className="size-3.5" />}
          {!automatic
            ? zh
              ? '打开灯串面板自由绘制'
              : 'Open free drawing panel'
            : hasLights
              ? zh
                ? '再装一串'
                : 'Add another'
              : zh
                ? '装灯'
                : 'Install lights'}
        </button>
      )}
      {error?.host === node.id && (
        <p role="alert" className="text-xs text-destructive">
          {error.text}
        </p>
      )}
    </fieldset>
  )
}

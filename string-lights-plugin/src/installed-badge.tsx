'use client'

import { type AnyNode, type AnyNodeId, useScene } from '@pascal-app/core'
import { useInteractionScope } from '@pascal-app/editor'
import { useI18n } from '@pascal-app/editor/i18n'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@pascal-app/editor/ui/dropdown-menu'
import { useViewer } from '@pascal-app/viewer'
import { Lightbulb } from 'lucide-react'
import { useCallback, useEffect, useRef } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { selectLights } from './layer-selection'
import { installedLights } from './installed'
import { editInstalledLight, lightName, useLightHover } from './installed-lights'
import type { StringLightNode } from './schema'

function MenuEntry({ light, index }: { light: StringLightNode; index: number }) {
  const { locale } = useI18n()
  const hover = useLightHover(light.id)
  return (
    <DropdownMenuItem
      {...hover}
      className="max-w-64 cursor-pointer text-xs"
      onSelect={() => editInstalledLight(light.id)}
    >
      <span className="text-muted-foreground tabular-nums">{index + 1}</span>
      <span
        className="size-3 shrink-0 rounded-full border border-black/15"
        style={{ background: light.colors[0] }}
      />
      <span className="truncate">{lightName(light, locale === 'zh-CN')}</span>
    </DropdownMenuItem>
  )
}

function Badge({ first, lights }: { first: StringLightNode; lights: readonly StringLightNode[] }) {
  const { locale } = useI18n()
  const hover = useLightHover(first.id)
  const mine = useRef<AnyNodeId[]>([])
  const clearPreview = useCallback(() => {
    const viewer = useViewer.getState()
    if (viewer.previewSelectedIds === mine.current) viewer.setPreviewSelectedIds([])
  }, [])
  useEffect(() => clearPreview, [clearPreview])
  const label = locale === 'zh-CN' ? '已安装灯串' : 'Installed lights'
  const button = (
    <button
      aria-label={label}
      title={label}
      className="flex h-6 max-w-8 items-center gap-0.5 rounded-md px-1 text-[11px] tabular-nums hover:bg-violet-400/20 focus-visible:ring-1 focus-visible:ring-ring"
      type="button"
      {...(lights.length === 1
        ? { ...hover, onClick: () => editInstalledLight(first.id) }
        : {
            onMouseEnter: () => {
              if (useInteractionScope.getState().scope.kind !== 'idle') return
              const viewer = useViewer.getState()
              viewer.setHoveredId(null)
              mine.current = lights.map((light) => light.id as AnyNodeId)
              viewer.setPreviewSelectedIds(mine.current)
            },
            onMouseLeave: clearPreview,
          })}
    >
      <Lightbulb className="size-3.5 shrink-0 text-amber-500" />
      <span>{lights.length}</span>
    </button>
  )
  return lights.length === 1 ? (
    button
  ) : (
    <DropdownMenu modal={false} onOpenChange={clearPreview}>
      <DropdownMenuTrigger asChild>{button}</DropdownMenuTrigger>
      <DropdownMenuContent align="start" side="right" className="z-[100]">
        <DropdownMenuItem
          className="cursor-pointer text-xs font-medium"
          onSelect={() => selectLights(lights)}
        >
          {locale === 'zh-CN' ? '全选编辑' : 'Edit all'} · {lights.length}
        </DropdownMenuItem>
        {lights.map((light, index) => (
          <MenuEntry key={light.id} light={light} index={index} />
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export default function InstalledBadge({ node }: { node?: AnyNode }) {
  const lights = useScene(useShallow((s) => node && installedLights(s.nodes).byHost.get(node.id)))
  return lights?.[0] ? <Badge first={lights[0]} lights={lights} /> : null
}

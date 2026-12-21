'use client'

import { type AnyNode, type AnyNodeId, emitter, nodeRegistry, useScene } from '@pascal-app/core'
import { useInteractionScope } from '@pascal-app/editor'
import { useI18n } from '@pascal-app/editor/i18n'
import { useViewer } from '@pascal-app/viewer'
import { ChevronRight, Focus } from 'lucide-react'
import { useCallback, useEffect, useMemo } from 'react'
import { selectLights } from './layer-selection'
import { installedLights } from './installed'
import { products } from './products'
import { isStringLight, type StringLightNode } from './schema'

export function editInstalledLight(id: string, append = false) {
  const light: unknown = useScene.getState().nodes[id as AnyNodeId]
  if (isStringLight(light)) selectLights([light], '', append)
}

export function useLightHover(id: string) {
  const enter = () => {
    if (useInteractionScope.getState().scope.kind === 'idle')
      useViewer.getState().setHoveredId(id as AnyNodeId)
  }
  const leave = useCallback(() => {
    const viewer = useViewer.getState()
    if (viewer.hoveredId === id) viewer.setHoveredId(null)
  }, [id])
  useEffect(() => leave, [leave])
  return { onMouseEnter: enter, onMouseLeave: leave, onFocus: enter, onBlur: leave }
}

export function lightName(light: StringLightNode, zh: boolean) {
  const head = light.bulbHead
  const match = products.find(([h, f]) => h === head && f === 'strand')
  const product = light.asset?.name.trim() || match?.[zh ? 2 : 3]
  const side = light.quickMount === 'path' && light.boundary?.side
  const labels: string[] = light.lightZone ? [light.lightZone.label] : []
  if (side === 'left') labels.push(zh ? '左侧' : 'Left')
  if (side === 'right') labels.push(zh ? '右侧' : 'Right')
  if (light.name && light.name !== '灯串' && light.name !== product) labels.push(light.name)
  labels.push(product || head.toUpperCase())
  if (light.fixture !== 'strand') {
    if (light.fixture === 'icicle') labels.push(zh ? '冰条灯' : 'Icicles')
    if (light.fixture === 'curtain') labels.push(zh ? '窗帘灯' : 'Curtain')
    if (light.fixture === 'stake') labels.push(zh ? '地插灯' : 'Stakes')
    if (light.fixture === 'clip') labels.push(zh ? '夹灯' : 'Clips')
  }
  if (light.missingSupports?.length) labels.push(zh ? '待重挂' : 'Reattach')
  if (!light.visible) labels.push(zh ? '已隐藏' : 'Hidden')
  return labels.join(' · ')
}

export function nodeName(node: AnyNode, label: (text: string) => string) {
  return node.name || label(nodeRegistry.get(node.type)?.presentation?.label || node.type)
}

function InstalledLightRow({
  light,
  selected,
  title,
  subtitle,
}: {
  light: StringLightNode
  selected: boolean
  title: string
  subtitle: string
}) {
  const hover = useLightHover(light.id)
  const { locale } = useI18n()
  const focus = () => emitter.emit('camera-controls:focus', { nodeId: light.id as AnyNodeId })
  const colors = light.colorRule === 'uniform' ? light.colors.slice(0, 1) : light.colors
  return (
    <div className="relative">
      <button
        {...hover}
        type="button"
        data-installed-light={light.id}
        aria-pressed={selected}
        title={[title, subtitle].filter(Boolean).join(' · ')}
        onClick={(e) => editInstalledLight(light.id, e.shiftKey || e.ctrlKey || e.metaKey)}
        onDoubleClick={focus}
        className="flex w-full min-w-0 items-center gap-2 rounded-lg border border-border/50 bg-secondary/60 px-2.5 py-2 text-left text-xs transition-colors hover:bg-accent focus-visible:ring-1 focus-visible:ring-ring aria-pressed:border-violet-400 aria-pressed:bg-violet-500/10"
      >
        <span
          aria-hidden="true"
          className="size-3.5 shrink-0 rounded-full border border-black/15"
          style={{
            background: colors.length === 1 ? colors[0] : `conic-gradient(${colors.join(',')})`,
          }}
        />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="truncate font-medium">{title}</span>
          {subtitle && <span className="truncate text-muted-foreground">{subtitle}</span>}
        </span>
        {selected ? (
          <span className="w-5" />
        ) : (
          <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" />
        )}
      </button>
      {selected && (
        <button
          type="button"
          onClick={focus}
          aria-label={locale === 'zh-CN' ? '定位灯串' : 'Focus lights'}
          title={locale === 'zh-CN' ? '定位灯串' : 'Focus lights'}
          className="absolute right-1 top-1/2 grid size-7 -translate-y-1/2 place-items-center rounded-lg text-violet-500 hover:bg-violet-400/20"
        >
          <Focus size={16} />
        </button>
      )}
    </div>
  )
}

export function InstalledLights({ hostId }: { hostId: string }) {
  const nodes = useScene((s) => s.nodes)
  const selectedIds = useViewer((s) => s.selection.selectedIds)
  const { locale, label } = useI18n()
  const zh = locale === 'zh-CN'
  const rows = useMemo(() => {
    const { byHost, hosts } = installedLights(nodes)
    const lights = byHost.get(hostId) ?? []
    const seen = new Map<string, number>()
    return lights.map((light) => {
      const level = light.parentId ? nodes[light.parentId as AnyNodeId] : undefined
      const connected = hosts.get(light.id) ?? []
      const names = connected.map((host) => nodeName(host, label))
      const text = lightName(light, zh)
      const subtitle = [
        level?.name,
        names.length ? names.join(' · ') : zh ? '自由路径' : 'Free path',
      ]
        .filter(Boolean)
        .join(' · ')
      const key = `${text}\n${subtitle}`
      const index = (seen.get(key) ?? 0) + 1
      seen.set(key, index)
      const title = index > 1 ? `${text} (${index})` : text
      return { light, title, subtitle }
    })
  }, [nodes, hostId, label, zh])
  if (!rows.length) return null
  return (
    <div className="min-w-0 space-y-2">
      <div className="flex items-center justify-between gap-2 text-xs font-medium">
        <span>
          {zh ? '已安装灯串' : 'Installed lights'} · {rows.length}
        </span>
        {rows.length > 1 && (
          <button
            type="button"
            className="rounded-md bg-violet-500/15 px-2 py-1.5 hover:bg-violet-500/25"
            onClick={() => selectLights(rows.map(({ light }) => light))}
          >
            {zh ? '全选编辑' : 'Edit all'}
          </button>
        )}
      </div>
      <div className="space-y-1.5">
        {rows.map(({ light, title, subtitle }) => (
          <InstalledLightRow
            key={light.id}
            selected={selectedIds.includes(light.id as AnyNodeId)}
            light={light}
            title={title}
            subtitle={subtitle}
          />
        ))}
      </div>
    </div>
  )
}

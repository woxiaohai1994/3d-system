'use client'

import { type AnyNodeId, useScene } from '@pascal-app/core'
import { useEditor, useInteractionScope } from '@pascal-app/editor'
import { useI18n } from '@pascal-app/editor/i18n'
import { useViewer } from '@pascal-app/viewer'
import { Lock } from 'lucide-react'
import { hostForSelection, installedLights } from './installed'
import { lightName, nodeName, useLightHover } from './installed-lights'
import { StrandScope } from './strand-tabs'
import { warmLightingPanel } from './install-button'
import { startSelection } from './host-install'
import { mountKind } from './quick-layout'
import { useLightDraft } from './store'
import { selectLights } from './layer-selection'
import { locked, useLayerView } from './light-layers'
import { LIGHT_KIND, type StringLightNode } from './schema'

function Strand({
  light,
  index,
  selected,
}: {
  light: StringLightNode
  index: number
  selected: boolean
}) {
  const hover = useLightHover(light.id)
  const { locale } = useI18n()
  const zh = locale === 'zh-CN'
  const colors = light.colorRule === 'uniform' ? light.colors.slice(0, 1) : light.colors
  const name = lightName(light, zh)
  const isLocked = locked(light)
  const label = [
    zh ? '第 ' + (index + 1) + ' 条' : 'Strand ' + (index + 1),
    name,
    isLocked && (zh ? '已锁定' : 'Locked'),
  ]
    .filter(Boolean)
    .join(' · ')
  return (
    <button
      type="button"
      {...hover}
      data-host-strand={light.id}
      title={label}
      aria-label={label}
      aria-pressed={selected}
      onClick={(e) => selectLights([light], '', e.shiftKey || e.ctrlKey || e.metaKey)}
      className="flex h-7 min-w-0 items-center gap-1 rounded-md bg-secondary px-1.5 hover:bg-accent aria-pressed:bg-violet-500/20 aria-pressed:text-violet-700 dark:aria-pressed:text-violet-200"
    >
      <span
        className="size-2.5 shrink-0 rounded-full border border-black/15"
        style={{
          background: colors.length === 1 ? colors[0] : 'conic-gradient(' + colors.join(',') + ')',
        }}
      />
      <span className="tabular-nums">{index + 1}</span>
      <span className="truncate">{name}</span>
      {isLocked && <Lock size={11} className="ml-auto shrink-0" />}
    </button>
  )
}

export default function HostLightSummary() {
  const { label } = useI18n()
  const ids = useViewer((s) => s.selection.selectedIds)
  const preferred = useLayerView((s) => s.hostId)
  const nodes = useScene((s) => s.nodes)
  const readOnly = useScene((s) => s.readOnly)
  const idle = useInteractionScope((s) => s.scope.kind === 'idle')
  const drawing = useEditor((s) => s.tool === LIGHT_KIND)
  if (!idle || drawing || !ids.length) return null
  const index = installedLights(nodes)
  const hostId = hostForSelection(index, ids, preferred)
  if (!hostId) return null
  const rows = index.byHost.get(hostId)!
  const onHost = ids[0] === hostId
  const host = nodes[hostId as AnyNodeId]
  if (!host) return null
  const selected = new Set<string>(ids)
  const count = onHost ? 0 : selected.size
  const mode = onHost ? 'host' : count === 1 ? 'single' : count === rows.length ? 'all' : 'partial'
  const canAdd =
    host.visible &&
    !readOnly &&
    (host.type === 'item' || host.type === 'building' || !!mountKind(host))
  return (
    <div data-host-lights={hostId} className="shrink-0 border-t border-border/50 px-3 py-2">
      <StrandScope
        prepareCreate={canAdd ? warmLightingPanel : undefined}
        name={nodeName(host, label)}
        total={rows.length}
        count={count}
        number={rows.findIndex((l) => selected.has(l.id)) + 1}
        mode={mode}
        create={
          canAdd
            ? () => {
                try {
                  startSelection([hostId])
                } catch (e) {
                  useLightDraft.setState({ error: e instanceof Error ? e.message : String(e) })
                }
              }
            : undefined
        }
        single={() =>
          selectLights([
            rows.find((l) => l.id === useLayerView.getState().lastStrand) ??
              rows.find((l) => selected.has(l.id)) ??
              rows[0]!,
          ])
        }
        all={() => selectLights(rows)}
      >
        {rows.map((light, i) => (
          <Strand key={light.id} light={light} index={i} selected={selected.has(light.id)} />
        ))}
      </StrandScope>
    </div>
  )
}

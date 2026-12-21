'use client'
import { type AnyNodeId, emitter, nodeRegistry, useScene } from '@pascal-app/core'
import { useViewer } from '@pascal-app/viewer'
import { useI18n } from '@pascal-app/editor/i18n'
import {
  ChevronRight,
  Folder,
  FolderOpen,
  FolderPlus,
  Search,
  Lock,
  Link2,
  Focus,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useText } from './controls'
import { installedLights } from './installed'
import { lightName, useLightHover } from './installed-lights'
import { layers, layerOf, locked, organize, useLayerView, type Layer } from './light-layers'
import { sameHead, selectGroup, selectLights } from './layer-selection'
import { chip, EyeButton, LayerActions, NewGroup } from './layer-actions'
import type { StringLightNode as Light } from './schema'

type Entry = { light: Light; title: string; subtitle: string; keywords: string }
type Bucket = { id: string; label: string; group?: Layer; rows: Entry[] }
const rowStyle =
  'flex min-w-0 items-center rounded-lg text-xs hover:bg-accent/60 data-[selected=true]:bg-violet-500/15 data-[selected=true]:text-violet-700 dark:data-[selected=true]:text-violet-200'
function Row({
  entry,
  selected,
  onPick,
  onDrag,
}: {
  entry: Entry
  selected: boolean
  onPick: (e: React.MouseEvent) => void
  onDrag: () => void
}) {
  const { light: l, title, subtitle } = entry
  const hover = useLightHover(l.id),
    t = useText()
  const colors = l.colorRule === 'uniform' ? l.colors.slice(0, 1) : l.colors
  const focus = () => emitter.emit('camera-controls:focus', { nodeId: l.id as AnyNodeId })
  return (
    <div
      className={rowStyle + ' pl-2'}
      data-selected={selected}
      draggable={!locked(l)}
      onDragStart={onDrag}
    >
      <button
        type="button"
        {...hover}
        data-installed-light={l.id}
        className="flex min-w-0 flex-1 scroll-mt-44 items-center gap-2 py-1.5 text-left"
        aria-pressed={selected}
        onClick={onPick}
        onDoubleClick={focus}
        title={title + ' · ' + subtitle}
      >
        <span
          className="size-3 shrink-0 rounded-full border border-black/10"
          style={{
            background:
              colors.length === 1 ? colors[0] : 'conic-gradient(' + colors.join(',') + ')',
          }}
        />
        <span className="min-w-0 flex-1">
          <span className="block truncate">{title}</span>
          <span className="block truncate text-[11px] text-muted-foreground">{subtitle}</span>
        </span>
        {locked(l) && <Lock size={12} />}
      </button>
      {selected && (
        <button
          type="button"
          className="p-1.5"
          aria-label={t('定位灯串', 'Focus light')}
          onClick={focus}
        >
          <Focus size={14} />
        </button>
      )}
      <EyeButton rows={[l]} />
    </div>
  )
}
export default function LayerList() {
  const nodes = useScene((s) => s.nodes),
    ids = useViewer((s) => s.selection.selectedIds)
  const container = useRef<HTMLDivElement>(null)
  const selected = new Set<string>(ids),
    v = useLayerView()
  const { label, locale } = useI18n(),
    t = useText()
  const [tab, setTab] = useState(0),
    [query, setQuery] = useState(''),
    [form, setForm] = useState<'empty' | 'group'>()
  const [expanded, expand] = useState(new Set<string>()),
    [drop, setDrop] = useState('')
  const [drag, setDrag] = useState<Light[]>([])
  useEffect(() => {
    if (!v.requestGroup) return
    setForm('group')
    useLayerView.setState({ requestGroup: false })
  }, [v.requestGroup])
  const data = layers(nodes),
    index = installedLights(nodes)
  const q = query.trim().toLowerCase()
  const buckets = useMemo(() => {
    const map = new Map<string, Bucket>()
    const put = (id: string, text: string, entry?: Entry, group?: Layer) => {
      if (!map.has(id)) map.set(id, { id, label: text, rows: [], group })
      if (entry) map.get(id)!.rows.push(entry)
    }
    if (tab === 0) for (const g of data.groups) put(g.id, g.name, undefined, g)
    const duplicates = new Map<string, number>()
    const hostNames = new Map<string, string>()
    const hostCounts = new Map<string, number>()
    for (const l of index.all) {
      const g = layerOf(l, data),
        hosts = index.hosts.get(l.id) ?? []
      const names = hosts.map((h) => {
        const known = hostNames.get(h.id)
        if (known) return known
        const name = h.name || label(nodeRegistry.get(h.type)?.presentation?.label || h.type)
        const ordinal = (hostCounts.get(name) ?? 0) + 1
        hostCounts.set(name, ordinal)
        const shown = ordinal === 1 ? name : name + ' (' + ordinal + ')'
        hostNames.set(h.id, shown)
        return shown
      })
      const subtitle = names.join(' · ') || t('自由路径', 'Free path')
      const text = lightName(l, locale === 'zh-CN'),
        key = text + subtitle
      const n = (duplicates.get(key) ?? 0) + 1
      duplicates.set(key, n)
      const title = text + (n > 1 ? ' (' + n + ')' : '')
      const head =
        l.asset?.name ||
        (l.bulbHead === 'mini' ? t('裸灯头', 'Bare LED') : l.bulbHead.toUpperCase())
      const entry = {
        light: l,
        title,
        subtitle,
        keywords: [title, subtitle, head, g?.name, nodes[l.parentId as AnyNodeId]?.name]
          .join(' ')
          .toLowerCase(),
      }
      if (q && !entry.keywords.includes(q)) continue
      if (tab === 0) put(g?.id ?? 'none', g?.name ?? t('未分组', 'Ungrouped'), entry, g)
      else if (tab === 1) put('p:' + sameHead(l), head, entry)
      else if (hosts.length) hosts.forEach((h, i) => put('h:' + h.id, names[i]!, entry))
      else put('free', subtitle, entry)
    }
    return [...map.values()].filter((b) => !q || b.rows.length)
  }, [data, tab, index, q, label, locale, nodes])
  const all = [...new Set(buckets.flatMap((b) => b.rows.map((r) => r.light)))]
  const picked = index.all.filter((l) => selected.has(l.id))
  const append = (e: React.MouseEvent) => v.multi || e.shiftKey || e.ctrlKey || e.metaKey
  const toggle = (id: string) => {
    const next = new Set(expanded)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    expand(next)
  }
  const empty = data.byId.get(v.group)
  const reveal =
    ids.length === 1
      ? buckets.find((b) => b.rows.some((r) => selected.has(r.light.id)))?.id
      : undefined
  useEffect(() => {
    if (reveal) expand((prev) => (prev.has(reveal) ? prev : new Set(prev).add(reveal)))
  }, [reveal, ids])
  const flat = tab === 0 && !data.groups.length && index.all.length <= 12
  const search = t('搜索物品或灯款', 'Search objects or lights')
  useEffect(() => {
    container.current?.closest('[data-string-light-creator]')?.scrollTo({ top: 0 })
  }, [q, tab])
  const revealed = !!reveal && (flat || expanded.has(reveal))
  useEffect(() => {
    if (!revealed || q) return
    container.current
      ?.querySelector<HTMLElement>('[data-installed-light][aria-pressed=true]')
      ?.scrollIntoView({ block: 'nearest' })
  }, [revealed, ids, q])
  return (
    <div
      className="space-y-2 text-xs"
      ref={container}
      data-layer-list=""
      onDragEnd={() => {
        setDrag([])
        setDrop('')
      }}
    >
      <div className="sticky top-0 z-10 -mx-1 space-y-2 bg-background px-1 py-1">
        <div className="flex items-center justify-between">
          <strong>{t('图层', 'Layers')}</strong>
          <button
            type="button"
            className={chip}
            aria-pressed={v.multi}
            onClick={() => useLayerView.setState({ multi: !v.multi })}
          >
            {t('多选', 'Multi')}
          </button>
          <button type="button" className={chip} onClick={() => setForm('empty')}>
            <FolderPlus size={14} />
            {t('新建组', 'New group')}
          </button>
        </div>
        {form && (
          <NewGroup
            rows={form === 'empty' ? [] : picked}
            close={() => {
              setForm(undefined)
              setTab(0)
              setQuery('')
            }}
          />
        )}
        <div className="grid grid-cols-3 gap-1 rounded-lg bg-secondary p-1">
          {[t('分组', 'Groups'), t('产品', 'Product'), t('物品', 'Object')].map((name, i) => (
            <button
              key={name}
              type="button"
              className="rounded-md py-1.5 aria-pressed:bg-background aria-pressed:shadow-sm"
              aria-pressed={tab === i}
              onClick={() => {
                setTab(i)
                setQuery('')
              }}
            >
              {name}
            </button>
          ))}
        </div>
        <label className="flex items-center gap-1.5 rounded-md border border-border px-2 focus-within:ring-1 focus-within:ring-violet-400">
          <Search size={14} />
          <input
            type="search"
            className="h-8 min-w-0 flex-1 bg-transparent outline-none"
            value={query}
            placeholder={search}
            aria-label={search}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.stopPropagation()}
          />
        </label>
        <div className="flex items-center gap-1">
          <span aria-live="polite" className="mr-auto text-muted-foreground">
            {picked.length
              ? t('已选 ', 'Selected ') + picked.length
              : t('共 ', 'Total ') + all.length}
            {t(' 串', '')}
          </span>
          <button
            type="button"
            className={chip}
            disabled={!all.length}
            onClick={() => selectLights(all)}
          >
            {q ? t('全选结果', 'All results') : t('全选', 'All')}
          </button>
          <button
            type="button"
            className={chip}
            disabled={!picked.some((l) => !locked(l))}
            onClick={() => setForm('group')}
          >
            {t('编组', 'Group')}
          </button>
        </div>
      </div>
      {empty && !data.members.get(empty.id)?.length && (
        <LayerActions rows={[]} emptyGroup={empty} />
      )}
      {!buckets.length && (
        <div className="py-4 text-center text-muted-foreground">
          {q ? t('未找到匹配的灯串', 'No results') : t('暂无已安装灯串', 'No lights installed')}
        </div>
      )}
      {buckets.map((b) => {
        const rows = b.rows.map((r) => r.light),
          g = q ? undefined : b.group
        const open = flat || !!q || expanded.has(b.id)
        const active = g
          ? g.id === v.group
          : !!rows.length && picked.length === rows.length && rows.every((l) => selected.has(l.id))
        const Icon = open ? FolderOpen : Folder
        return (
          <div key={b.id} data-light-bucket={b.id}>
            {!flat && (
              <div
                className={rowStyle + (drop === b.id ? ' ring-1 ring-violet-400' : '')}
                data-selected={active}
                onDragOver={(e) => {
                  if (!drag.length || !g || g.locked) return
                  e.preventDefault()
                  setDrop(b.id)
                }}
                onDragLeave={() => setDrop('')}
                onDrop={(e) => {
                  if (!drag.length || !g || g.locked) return
                  e.preventDefault()
                  organize(drag, { id: g.id })
                  selectGroup(g.id)
                  setDrag([])
                  setDrop('')
                }}
              >
                {!q && (
                  <button
                    type="button"
                    className="grid size-6 shrink-0 place-items-center"
                    aria-expanded={open}
                    aria-label={(open ? t('收起', 'Close') : t('展开', 'Expand')) + b.label}
                    onClick={() => toggle(b.id)}
                  >
                    <ChevronRight size={14} className={open ? 'rotate-90' : ''} />
                  </button>
                )}
                <button
                  type="button"
                  className="flex min-w-0 flex-1 items-center gap-1.5 py-2.5 text-left"
                  onClick={(e) => {
                    selectLights(rows, g?.id, append(e))
                    if (!q && g && rows.length <= 12) expand((prev) => new Set(prev).add(b.id))
                  }}
                  aria-pressed={active}
                  title={b.label}
                >
                  <Icon size={15} />
                  <span className="min-w-0 flex-1 truncate font-medium">{b.label}</span>
                  {g?.locked && <Lock size={12} />}
                  {g && Object.keys(g.links).length > 0 && <Link2 size={12} />}
                  <span className="text-muted-foreground">{rows.length}</span>
                </button>
                {!!rows.length && <EyeButton rows={rows} />}
              </div>
            )}
            {open && (
              <div className={flat ? '' : 'ml-2 border-l border-border/60 pl-1'}>
                {b.rows.map((r) => (
                  <Row
                    key={r.light.id}
                    entry={r}
                    selected={selected.has(r.light.id)}
                    onDrag={() => setDrag(selected.has(r.light.id) ? picked : [r.light])}
                    onPick={(e) => selectLights([r.light], '', append(e))}
                  />
                ))}
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}

'use client'

import { sceneRegistry, useLiveNodeOverrides } from '@pascal-app/core'
import { SegmentedControl, useEditor } from '@pascal-app/editor'
import { catalogDisplayName, catalogMatchesSearch } from '@pascal-app/editor/catalog-label'
import { useI18n } from '@pascal-app/editor/i18n'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@pascal-app/editor/ui/dialog'
import { useEffect, useMemo, useState } from 'react'
import { type BulbHead, acceptsHead } from './appearance'
import { retryLampModel, useLightAssets } from './assets'
import { checkLightChange } from './commands'
import { appearancePatch, type ModelChoice } from './model-choice'
import { ModelThumbnail } from './model-preview'
import type { LightSettings } from './schema'

const buttonBase =
  'h-9 rounded-lg border px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-40'
const button = `${buttonBase} border-border/60 bg-secondary text-foreground hover:bg-accent`
const heads = ['s14', 'c6', 'c9', 'mini'] as const
type Entry = {
  key: string
  name: string
  detail: string
  choice: ModelChoice
  thumbnail?: string
  head?: BulbHead
}

export function BulbModelPicker({
  value,
  installedId,
  onChange,
}: {
  value: LightSettings
  installedId?: string
  onChange: (patch: Partial<LightSettings>) => void
}) {
  const { locale } = useI18n()
  const t = (zh: string, en: string) => (locale === 'zh-CN' ? zh : en)
  const assets = useLightAssets((s) => s.assets)
  const updateCollection = useLightAssets((s) => s.updateCollection)
  const [open, setOpen] = useState(false)
  const [tab, setTab] = useState('dedicated')
  const [query, setQuery] = useState('')
  const [selectedKey, setSelectedKey] = useState<string | null>(null)
  const [percent, setPercent] = useState(100)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const names = {
    s14: t('S14 灯泡', 'S14 bulb'),
    c6: t('C6 草莓壳', 'C6 strawberry bulb'),
    c9: t('C9 尖头灯泡', 'C9 pointed bulb'),
    mini: t('裸灯头', 'Mini LED'),
  }
  const descriptions = {
    s14: t('户外黑线，灯泡自然朝下。', 'Outdoor cable, downward-facing glass bulb.'),
    c6: t(
      '小型草莓形棱面灯壳，排列方式可单独设置。',
      'Small faceted strawberry shell; arrange independently.',
    ),
    c9: t('尖头灯壳，可选夹装和地插。', 'Pointed lens with optional clips or stakes.'),
    mini: t('与 C6 共用灯座和绞线。', 'Shares its socket and cable with C6.'),
  }
  const builtin: Entry[] = heads
    .filter((head) => acceptsHead(head, value.fixture))
    .map((head) => ({
      key: `builtin:${head}`,
      name: names[head],
      detail: descriptions[head],
      head,
      choice: { kind: 'builtin', head },
    }))
  const imported: Entry[] = assets.map((asset) => ({
    key: `asset:${asset.id}`,
    name: catalogDisplayName(locale, asset),
    detail: t('模型重复单元', 'Model repeat unit'),
    thumbnail: asset.thumbnail,
    choice: { kind: 'asset', asset },
  }))
  const current = value.asset
    ? (imported.find((entry) => entry.key === `asset:${value.asset!.id}`) ?? {
        key: 'current',
        name: value.asset.name,
        detail: t('当前模型 · 库中暂不可用', 'Current model · unavailable in library'),
        choice: { kind: 'current' } as ModelChoice,
      })
    : (builtin.find((entry) => entry.head === value.bulbHead) ?? builtin[0]!)
  const dedicated = imported.filter(
    (entry) => entry.choice.kind === 'asset' && entry.choice.asset.stringLight,
  )
  const list =
    tab === 'library'
      ? imported
      : [
          ...builtin,
          ...dedicated,
          ...(value.asset && !dedicated.some((e) => e.key === current.key) ? [current] : []),
        ]
  const search = query.trim().toLocaleLowerCase()
  const filtered = list.filter(
    (entry) =>
      `${entry.name} ${entry.detail}`.toLocaleLowerCase().includes(search) ||
      (entry.choice.kind === 'asset' && catalogMatchesSearch(entry.choice.asset, search)),
  )
  const selected = list.find((entry) => entry.key === selectedKey)
  const needsCollection = selected?.choice.kind === 'asset' && !selected.choice.asset.stringLight
  const asset = selected?.choice.kind === 'asset' ? selected.choice.asset : undefined
  const head = selected?.head
  const patch = useMemo(() => {
    if (!open || (!asset && !head)) return
    const next = appearancePatch(
      value,
      asset ? { kind: 'asset', asset } : { kind: 'builtin', head: head! },
    )
    if (next.asset) next.modelScale = percent / 100
    return Object.keys(next).length ? next : undefined
  }, [asset, head, open, value, percent])
  const src = patch?.asset?.src
  const mounted = useLightAssets((s) => (installedId && src ? s.mounted[installedId] : undefined))
  const failed = useLightAssets((s) => !!src && s.errors[src])
  const [check, setCheck] = useState<{ patch: Partial<LightSettings>; issue: string }>()
  useEffect(() => {
    if (!installedId || !patch) return
    const live = useLiveNodeOverrides.getState()
    live.set(installedId, patch)
    return () => live.clearFields(installedId, Object.keys(patch))
  }, [installedId, patch])
  useEffect(() => {
    if (!installedId || !patch) return
    if (src && mounted?.src !== src) {
      setCheck(undefined)
      return
    }
    try {
      checkLightChange(installedId, patch)
      setCheck({ patch, issue: '' })
    } catch (e) {
      setCheck({ patch, issue: e instanceof Error ? e.message : String(e) })
    }
  }, [installedId, mounted, patch, src])
  const issue =
    installedId && src && !sceneRegistry.nodes.has(installedId)
      ? t('请先在三维视图中显示这条灯串。', 'Show this light string in the 3D view first.')
      : installedId && patch && failed && mounted?.src !== src
        ? t(
            '灯头加载失败，请检查模型或换一款。',
            'Model unavailable. Check the file or try another bulb.',
          )
        : check?.patch === patch
          ? check?.issue
          : ''
  const pending = !!installedId && !!patch && !issue && check?.patch !== patch
  const changeOpen = (next: boolean) => {
    if (busy) return
    if (next) {
      setPercent(100)
      setTab('dedicated')
      setQuery('')
      setSelectedKey(current.key)
      setError('')
    }
    setOpen(next)
  }
  const apply = async () => {
    if (!selected || issue || pending) return
    setBusy(true)
    setError('')
    try {
      if (needsCollection && updateCollection && selected.choice.kind === 'asset')
        await updateCollection(selected.choice.asset.id, true)
      if (patch) onChange(patch)
      setOpen(false)
    } catch (e) {
      setError(
        e instanceof Error ? e.message : t('保存失败，请重试。', 'Save failed. Please retry.'),
      )
    } finally {
      setBusy(false)
    }
  }
  const remove = async () => {
    if (!updateCollection || selected?.choice.kind !== 'asset') return
    setBusy(true)
    setError('')
    try {
      await updateCollection(selected.choice.asset.id, false)
      setSelectedKey(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : t('操作失败，请重试。', 'Please retry.'))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogTrigger asChild>
        <button
          type="button"
          aria-label={t('选择灯串外观', 'Choose string-light appearance')}
          className="flex w-full items-center gap-3 rounded-xl border border-border/60 bg-secondary/50 p-2 text-left transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span className="h-16 w-20 shrink-0 overflow-hidden rounded-lg bg-background/60">
            <ModelThumbnail src={current.thumbnail} head={current.head} label={current.name} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[10px] text-muted-foreground">
              {t('灯头模型', 'Bulb model')}
            </span>
            <span
              className="mt-1 block truncate text-xs font-medium text-foreground"
              title={current.name}
            >
              {current.name}
            </span>
          </span>
          <span className="pr-1 text-xs text-muted-foreground">{t('更换', 'Change')} ›</span>
        </button>
      </DialogTrigger>
      <DialogContent
        className="flex max-h-[85dvh] flex-col gap-0 overflow-hidden p-0 text-foreground sm:max-w-3xl"
        onKeyDown={(e) => e.stopPropagation()}
        onKeyUp={(e) => e.stopPropagation()}
        onEscapeKeyDown={(e) => {
          e.preventDefault()
          e.stopPropagation()
          changeOpen(false)
        }}
      >
        <DialogHeader className="border-b border-border/50 px-5 py-5 pr-12">
          <DialogTitle>{t('选择灯串外观', 'Choose string-light appearance')}</DialogTitle>
          <DialogDescription className="text-xs leading-relaxed">
            {t('选择灯头或重复单元。', 'Choose a bulb or repeat unit.')}
          </DialogDescription>
        </DialogHeader>
        <div className="flex min-h-0 flex-1 flex-col sm:flex-row">
          <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-3 p-4">
            <SegmentedControl
              value={tab}
              options={[
                { value: 'dedicated', label: t('灯串专用', 'String lights') },
                { value: 'library', label: t('从模型库添加', 'Add from library') },
              ]}
              onChange={(v) => {
                if (!busy) {
                  setTab(v)
                  setQuery('')
                  setSelectedKey(null)
                  setError('')
                }
              }}
            />
            <input
              aria-label={t('搜索灯串模型', 'Search light models')}
              placeholder={t('搜索名称…', 'Search names…')}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="h-9 shrink-0 rounded-lg border border-border/60 bg-secondary/50 px-3 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
            <div className="min-h-0 overflow-y-auto" style={{ height: 'min(42vh, 360px)' }}>
              <div className="grid grid-cols-2 gap-2">
                {filtered.map((entry) => (
                  <button
                    key={entry.key}
                    type="button"
                    disabled={busy}
                    aria-pressed={selectedKey === entry.key}
                    onClick={() => {
                      setError('')
                      if (entry.key !== selectedKey) setPercent(100)
                      setSelectedKey(entry.key)
                    }}
                    className="group min-w-0 overflow-hidden rounded-xl border border-border/50 bg-secondary/30 text-left transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-pressed:border-ring aria-pressed:bg-accent disabled:opacity-50"
                  >
                    <div className="relative h-28 bg-background/30">
                      <ModelThumbnail src={entry.thumbnail} head={entry.head} label={entry.name} />
                      {selectedKey === entry.key && (
                        <span
                          aria-hidden
                          className="absolute right-2 top-2 flex size-5 items-center justify-center rounded-full bg-primary text-xs text-primary-foreground"
                        >
                          ✓
                        </span>
                      )}
                    </div>
                    <div className="px-3 pb-3 pt-2">
                      <span className="block truncate text-xs font-medium" title={entry.name}>
                        {entry.name}
                      </span>
                      <span className="mt-1 block text-[10px] text-muted-foreground">
                        {entry.choice.kind === 'builtin'
                          ? t('内置灯头', 'Built-in bulb')
                          : entry.key === current.key
                            ? t('当前使用', 'In use')
                            : entry.choice.kind === 'asset' && entry.choice.asset.stringLight
                              ? t('灯串专用', 'String-light model')
                              : t('模型库', 'Model library')}
                      </span>
                    </div>
                  </button>
                ))}
              </div>
              {!filtered.length && (
                <p className="py-12 text-center text-xs text-muted-foreground">
                  {t('没有找到模型，试试其他名称。', 'No models found. Try another name.')}
                </p>
              )}
            </div>
            <p className="text-[11px] leading-relaxed text-muted-foreground">
              {tab === 'dedicated'
                ? t(
                    '专用模型集中显示，可从模型库添加或移出。',
                    'Keep your light models together. Add or remove library models here.',
                  )
                : t(
                    '请挑选灯泡单元，确认后加入灯串专用。新模型请先在模型库导入并确认入库。',
                    'Pick a bulb unit to add to your light collection. Import and publish new models in the model library first.',
                  )}
            </p>
          </div>
          <div className="flex min-h-0 shrink flex-col gap-3 overflow-y-auto border-t border-border/50 bg-secondary/20 p-4 sm:w-60 sm:border-l sm:border-t-0">
            <div className="hidden h-32 shrink-0 overflow-hidden rounded-xl bg-background/40 sm:block">
              {selected && (
                <ModelThumbnail
                  src={selected.thumbnail}
                  head={selected.head}
                  label={selected.name}
                />
              )}
            </div>
            <div className="min-h-12">
              <p className="break-words text-sm font-medium">
                {selected?.name ?? t('选择一个外观', 'Select an appearance')}
              </p>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                {selected?.detail ?? t('点击左侧卡片查看。', 'Choose a card to preview.')}
              </p>
            </div>
            {selected?.choice.kind === 'asset' && (
              <>
                {patch?.asset && (
                  <label className="flex flex-col gap-2 text-xs">
                    <span className="flex items-center justify-between">
                      {t('整串灯头大小', 'Bulb scale')}
                      <span className="tabular-nums">{percent}%</span>
                    </span>
                    <input
                      type="range"
                      aria-label={t('整串灯头大小', 'Bulb scale')}
                      aria-valuetext={percent + '%'}
                      className="w-full cursor-pointer accent-foreground"
                      min={1}
                      max={200}
                      disabled={busy}
                      value={percent}
                      onChange={(e) => {
                        setError('')
                        setPercent(e.target.valueAsNumber)
                      }}
                    />
                  </label>
                )}
                <p className="text-xs tabular-nums text-muted-foreground">
                  {t('尺寸', 'Size')} ·{' '}
                  {selected.choice.asset.dimensions
                    ?.map((n) =>
                      Number((n * (patch?.asset ? percent : 100 * value.modelScale)).toFixed(2)),
                    )
                    .join(' × ')}{' '}
                  cm
                </p>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  {t(
                    '保留灯座、夹子和地插。选用后可调整接线点与发光材质。',
                    'Sockets, clips and stakes are kept. Adjust connection and luminous materials after selection.',
                  )}
                </p>
                {selected.choice.asset.stringLight && updateCollection && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={remove}
                    className="self-start text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground disabled:opacity-40"
                  >
                    {t('移出灯串专用', 'Remove from light collection')}
                  </button>
                )}
              </>
            )}
            {installedId && patch && !issue && (
              <p role="status" className="mt-auto text-xs text-muted-foreground">
                {pending
                  ? t('正在试装…', 'Checking fit…')
                  : t('可安装到当前灯串', 'Fits this string')}
              </p>
            )}
          </div>
        </div>
        <div className="shrink-0 border-t border-border/50 px-4 py-3">
          {(error || issue) && (
            <p role="alert" className="mb-3 text-xs text-destructive">
              {error || issue}
              {src && failed && (
                <button
                  type="button"
                  className="ml-3 font-medium text-foreground underline underline-offset-4"
                  onClick={() => retryLampModel(src)}
                >
                  {t('重新加载', 'Retry')}
                </button>
              )}
            </p>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              disabled={busy}
              className={`${button} text-muted-foreground`}
              onClick={() => {
                setOpen(false)
                useEditor.getState().setActiveSidebarPanel('items')
              }}
            >
              {t('打开模型库', 'Open model library')}
            </button>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={busy}
                className={button}
                onClick={() => changeOpen(false)}
              >
                {t('取消', 'Cancel')}
              </button>
              <button
                type="button"
                disabled={
                  busy ||
                  pending ||
                  !!issue ||
                  !selected ||
                  (!!needsCollection && !updateCollection)
                }
                className={`${buttonBase} border-transparent bg-foreground text-background hover:bg-foreground/90`}
                onClick={apply}
              >
                {pending
                  ? t('试装中…', 'Checking…')
                  : busy
                    ? t('保存中…', 'Saving…')
                    : needsCollection
                      ? t('加入专用并使用', 'Add & use')
                      : t('使用此外观', 'Use appearance')}
              </button>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}

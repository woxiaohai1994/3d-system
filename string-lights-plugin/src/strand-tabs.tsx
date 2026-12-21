'use client'

import { useText } from './controls'
import { useLayerView } from './light-layers'
import { useId, type ReactNode } from 'react'

export type StrandTab = 'install' | 'shape' | 'product' | 'light'
export function useStrandTab() {
  return useLayerView((s) => s.tab)
}
export function StrandTabs() {
  const tab = useStrandTab(),
    t = useText(),
    id = useId()
  const choices = [
    ['install', t('安装', 'Install')],
    ['shape', t('造型', 'Shape')],
    ['product', t('款式', 'Style')],
    ['light', t('灯效', 'Light')],
  ] as const
  return (
    <div
      role="tablist"
      aria-label={t('灯串设置', 'Strand settings')}
      data-strand-tabs=""
      className="sticky top-0 z-10 grid grid-cols-4 border-b border-border bg-background text-sm"
    >
      {choices.map(([k, name], i) => (
        <button
          type="button"
          key={k}
          id={id + k}
          role="tab"
          aria-selected={tab === k}
          tabIndex={tab === k ? 0 : -1}
          className="relative h-10 rounded-sm text-muted-foreground hover:bg-accent hover:text-foreground aria-selected:font-medium aria-selected:text-violet-600 dark:aria-selected:text-violet-300 aria-selected:after:absolute aria-selected:after:inset-x-2 aria-selected:after:bottom-0 aria-selected:after:h-0.5 aria-selected:after:rounded-full aria-selected:after:bg-violet-400"
          onClick={() => useLayerView.setState({ tab: k })}
          onKeyDown={(e) => {
            const j =
              e.key === 'ArrowRight'
                ? (i + 1) % 4
                : e.key === 'ArrowLeft'
                  ? (i + 3) % 4
                  : e.key === 'Home'
                    ? 0
                    : e.key === 'End'
                      ? 3
                      : -1
            if (j < 0) return
            e.preventDefault()
            e.stopPropagation()
            const next = choices[j]![0]
            useLayerView.setState({ tab: next })
            document.getElementById(id + next)?.focus()
          }}
        >
          {name}
        </button>
      ))}
    </div>
  )
}
export function StrandScope({
  name,
  total,
  count,
  number,
  mode,
  prepareCreate,
  create,
  single,
  all,
  children,
}: {
  name: string
  total: number
  count: number
  number?: number
  mode: 'new' | 'single' | 'all' | 'partial' | 'host'
  prepareCreate?: () => void
  create?: () => void
  single: () => void
  all: () => void
  children: ReactNode
}) {
  const t = useText()
  const buttons = [
    ['new', t('新装灯串', 'Add'), create],
    ['single', t('单条编辑', 'Edit one'), single],
    ['all', t('全选编辑', 'Edit all'), all],
  ] as const
  return (
    <div className="min-w-0 space-y-2.5 text-xs" data-strand-scope={mode}>
      <div className="flex items-center justify-between gap-2">
        <strong className="truncate text-sm" title={name}>
          {name}
        </strong>
        <span className="shrink-0 text-muted-foreground">
          {mode === 'single' && number
            ? t(`第 ${number} 条 / 共 ${total} 条`, `Strand ${number} of ${total}`)
            : count
              ? t('已选 ' + count + ' / ' + total, count + ' / ' + total + ' selected')
              : t('灯串 ' + total, total + ' lights')}
        </span>
      </div>
      <div className="flex gap-0.5 rounded-lg bg-secondary p-0.5">
        {buttons.map(([k, label, run]) => (
          <button
            type="button"
            key={k}
            onPointerEnter={k === 'new' ? prepareCreate : undefined}
            onFocus={k === 'new' ? prepareCreate : undefined}
            onClick={run}
            disabled={!run || (k === 'all' ? total < 2 : k !== 'new' && !total)}
            aria-pressed={mode === k}
            className="min-h-8 min-w-0 flex-1 rounded-md px-1 text-muted-foreground hover:text-foreground aria-pressed:bg-violet-500/20 aria-pressed:font-medium aria-pressed:text-violet-700 dark:aria-pressed:text-violet-200 disabled:opacity-40"
          >
            {label}
          </button>
        ))}
      </div>
      {total > 0 && (
        <div className="grid max-h-24 grid-cols-4 gap-1 overflow-y-auto p-0.5">{children}</div>
      )}
    </div>
  )
}

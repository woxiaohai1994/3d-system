'use client'
import { ChoiceMenu, Choice } from '@pascal-app/editor/ui/dropdown-menu'
import { wallAttachmentHeights, useScene, type AnyNodeId } from '@pascal-app/core'
import { SliderControl } from '@pascal-app/editor'
import { useState } from 'react'
import { heightIndices, changeElevation, type HeightScope } from './elevation'
import type { LightSettings } from './schema'
import { useText } from './controls'

type Patch = Pick<LightSettings, 'points' | 'anchors'>
export function HeightStrip({
  value,
  apply,
  preview = apply,
}: {
  value: LightSettings
  apply: (patch: Patch) => void
  preview?: (patch: Patch) => void
}) {
  const t = useText()
  const nodes = useScene((s) => s.nodes)
  const [scope, setScope] = useState<HeightScope>('all')
  const [start, from] = useState(0),
    [end, to] = useState(1)
  const [above, setAbove] = useState(false)
  const n = value.points.length
  const ids = heightIndices(n, scope, start, end, value.closed)
  const first = ids[0]!
  const owner = value.anchors.find((a) => a.index === first)?.nodeId
  const wall = owner ? nodes[owner as AnyNodeId] : null
  const heights = value.points.map((p) => p[1] + value.position[1])
  const support = wall?.type === 'wall' ? wallAttachmentHeights(wall, nodes) : undefined
  const base = support?.base ?? 0
  const top = support?.top ?? Math.max(3, ...heights) + 0.3
  const height = heights[first]!
  const fromTop = support !== undefined && above
  const toHeight = (v: number) => (fromTop ? top - v : base + v)
  const max = Math.max(0.1, top - base - 0.02)
  const button =
    'h-7 flex-1 rounded-md text-xs hover:bg-accent aria-pressed:bg-primary aria-pressed:text-primary-foreground'
  const options = (last: number) =>
    Array.from({ length: last }, (_, i) => i).map((i) => (
      <Choice key={i} value={i}>
        {i + 1}
      </Choice>
    ))
  const x = (i: number) => 12 + (i * 212) / (value.closed ? n : n - 1)
  const y = (v: number) => 62 - (54 * (v - base)) / Math.max(0.1, top - base)
  return (
    <div className="space-y-2 rounded-xl border border-border/60 p-2" data-height-strip>
      <div className="flex items-center gap-1 text-xs">
        <span className="pr-2 text-muted-foreground">{t('调整高度', 'Height')}</span>
        {(['all', 'edge', 'range'] as const).map((s, i) => (
          <button
            key={s}
            type="button"
            aria-pressed={scope === s}
            className={button}
            onClick={() => setScope(s)}
          >
            {t([value.closed ? '整圈' : '整条', '一边', '局部'][i]!, ['All', 'Edge', 'Range'][i]!)}
          </button>
        ))}
      </div>
      {scope !== 'all' && (
        <div className="flex items-center gap-2 text-xs">
          {t('从', 'From')}
          <ChoiceMenu
            aria-label={t('起点', 'First')}
            className="flex-1 rounded-md bg-secondary p-1"
            value={first}
            onPick={(picked) => from(Number(picked))}
          >
            {options(n - (!value.closed && scope === 'edge' ? 1 : 0))}
          </ChoiceMenu>
          {t('到', 'To')}
          {scope === 'edge' ? (
            <span className="flex-1">{ids[1]! + 1}</span>
          ) : (
            <ChoiceMenu
              aria-label={t('终点', 'Last')}
              className="flex-1 rounded-md bg-secondary p-1"
              value={ids.at(-1)}
              onPick={(picked) => to(Number(picked))}
            >
              {options(n)}
            </ChoiceMenu>
          )}
        </div>
      )}
      <svg
        viewBox="0 0 236 70"
        className="w-full rounded-lg bg-secondary"
        aria-label={t('侧面高度', 'Side elevation')}
      >
        <path d="M8 8H228 M8 62H228" stroke="currentColor" opacity=".25" strokeDasharray="3 3" />
        {heights.map((h, i) => {
          const j = (i + 1) % n
          return (
            <g key={x(i)}>
              {(value.closed || i < n - 1) && (
                <line
                  x1={x(i)}
                  y1={y(h)}
                  x2={x(i + 1)}
                  y2={y(heights[j]!)}
                  stroke={ids.includes(i) && ids.includes(j) ? '#a78bfa' : '#85858d'}
                  strokeWidth="2"
                />
              )}
              <circle cx={x(i)} cy={y(h)} r="3.5" fill={ids.includes(i) ? '#ffc961' : '#85858d'} />
            </g>
          )
        })}
      </svg>
      <div className="flex gap-1">
        <button
          type="button"
          className={button}
          aria-pressed={!fromTop}
          onClick={() => setAbove(false)}
        >
          {t('离地', 'Floor')}
        </button>
        {support !== undefined && (
          <button
            type="button"
            className={button}
            aria-pressed={fromTop}
            onClick={() => setAbove(true)}
          >
            {t('距顶', 'Ceiling')}
          </button>
        )}
        {ids.length > 1 && (
          <button
            type="button"
            className={button}
            onClick={() => apply(changeElevation(value, ids, height, true))}
          >
            {t('拉平', 'Level')}
          </button>
        )}
      </div>
      <SliderControl
        label={fromTop ? t('距顶', 'Ceiling gap') : t('离地', 'Above floor')}
        value={fromTop ? top - height : height - base}
        min={0.02}
        max={max}
        step={0.01}
        precision={2}
        unit="m"
        restoreOnCommit={false}
        onChange={(v) => preview(changeElevation(value, ids, toHeight(v)))}
        onCommit={(v) => apply(changeElevation(value, ids, toHeight(v)))}
      />
    </div>
  )
}

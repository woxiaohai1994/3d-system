'use client'

import { type AnyNodeId, useScene } from '@pascal-app/core'
import { nodeLevelFrame } from '@pascal-app/core/procedural-items'
import { useText } from './controls'
import { LightSlider } from './light-slider'
import { frameTrack, moveFrameEnd } from './frame-section'
import {
  fullFrame,
  type FrameRange,
  type FrameSeat,
  frameBand,
  frameGuide,
  frameRange,
} from './frame-guide'
import { buildCable } from './layout'
import type { LightSettings } from './schema'

export function FramePosition({
  host,
  value,
  chip,
  apply,
}: {
  host: Extract<import('@pascal-app/core').AnyNode, { type: 'window' | 'door' }>
  value: LightSettings
  chip: string
  apply: (seat: FrameSeat) => void
}) {
  const t = useText()
  const seat = value.frameSeat
  if (!seat) return null
  const band = frameBand(host, value.cableRadius)
  const location = (band.edge + band.travel * seat.across) * 1000
  const maxInset = Math.min(value.cableRadius, 0.003) * 1000
  const name = host.type === 'window' ? t('窗框位置', 'Window frame') : t('门框位置', 'Door frame')
  const across = (v: number) => apply({ ...seat, across: v, sides: undefined })
  const split = () =>
    apply({
      ...seat,
      sides: {
        top: seat.across,
        bottom: seat.across,
        left: seat.across,
        right: seat.across,
      },
    })
  const flip = value.anchors[0]!.localPosition[2] < 0
  const sides = band.travel > 0 ? seat.sides : undefined
  const labels = [
    ['top', t('上边', 'Top edge')],
    [flip ? 'right' : 'left', t('左边', 'Left edge')],
    [flip ? 'left' : 'right', t('右边', 'Right edge')],
    ['bottom', t('下边', 'Bottom edge')],
  ] as const
  return (
    <div
      data-frame-seat=""
      className="space-y-2 rounded-xl border border-border/60 bg-secondary/40 p-2.5"
    >
      <div className="flex items-center justify-between gap-1 text-xs">
        <strong>{name}</strong>
        {sides ? (
          <span className="text-muted-foreground">{t('距外边', 'From outer edge')}</span>
        ) : (
          <span className="tabular-nums text-muted-foreground">
            {t('距外边', 'From outer edge')} {Number(location.toFixed(1))} mm
          </span>
        )}
      </div>
      {band.travel > 0 && value.fixture !== 'curtain' && value.fixture !== 'icicle' && (
        <div className="flex gap-1">
          <button
            className={chip}
            type="button"
            aria-pressed={!sides}
            onClick={() => across(seat.across)}
          >
            {t('整体', 'Together')}
          </button>
          <button
            className={chip}
            type="button"
            aria-pressed={!!sides}
            onClick={() => {
              if (!sides) split()
            }}
          >
            {t('分边', 'By edge')}
          </button>
        </div>
      )}
      {sides && value.fixture !== 'curtain' && value.fixture !== 'icicle' ? (
        labels.map(([key, label]) => {
          if (host.type === 'door' && key === 'bottom') return null
          const set = (mm: number) =>
            apply({
              ...seat,
              sides: {
                ...sides,
                [key]: Math.max(0, Math.min(1, (mm / 1000 - band.edge) / band.travel)),
              },
            })
          return (
            <LightSlider
              key={key}
              label={label}
              unit="mm"
              step={0.1}
              precision={1}
              min={band.edge * 1000}
              max={(band.edge + band.travel) * 1000}
              value={(band.edge + sides[key] * band.travel) * 1000}
              onChange={set}
              onCommit={set}
            />
          )
        })
      ) : (
        <>
          <div className="relative flex h-8 items-center rounded-lg bg-black/10 px-2 dark:bg-black/30">
            <div className="pointer-events-none absolute inset-x-3 h-3.5 rounded-sm border-x-2 border-foreground/40 bg-foreground/10" />
            <input
              type="range"
              className="relative w-full cursor-ew-resize accent-[#16ac8f]"
              min={0}
              max={100}
              step={1}
              value={Math.round(seat.across * 100)}
              onChange={(e) => across(Number(e.target.value) / 100)}
              aria-label={name}
              aria-valuetext={location.toFixed(1) + ' mm'}
            />
          </div>
          <div className="grid grid-cols-3 gap-1">
            {[t('靠外沿', 'Outer'), t('框中央', 'Center'), t('靠内沿', 'Inner')].map((label, i) => (
              <button
                type="button"
                key={label}
                className={chip}
                aria-pressed={Math.abs(seat.across - i * 0.5) < 0.005}
                onClick={() => across(i * 0.5)}
              >
                {label}
              </button>
            ))}
          </div>
        </>
      )}
      <label className="flex items-center gap-2 text-xs">
        {t('压入', 'Inset')}
        <input
          type="range"
          className="min-w-0 flex-1 accent-primary"
          min={0}
          max={maxInset}
          step={0.1}
          value={Math.min(maxInset, seat.inset * 1000)}
          onChange={(e) => apply({ ...seat, inset: Number(e.target.value) / 1000 })}
        />
        <span className="min-w-12 text-right tabular-nums">
          {(seat.inset * 1000).toFixed(1)} mm
        </span>
      </label>
    </div>
  )
}

export function FramePicker({
  id,
  value,
  buttonClass,
  choose,
}: {
  id: string
  value: LightSettings
  buttonClass: string
  choose: (range: FrameRange) => void
}) {
  const t = useText()
  const nodes = useScene((s) => s.nodes)
  const host = nodes[id as AnyNodeId]
  if (host?.type !== 'window' && host?.type !== 'door') return null
  const { axes, position } = nodeLevelFrame(id, nodes)
  const icon = (range: FrameRange) => {
    const side = Math.sign(value.anchors[0]!.localPosition[2])
    const { path } = frameGuide(
      nodes,
      host,
      range,
      0,
      value.fixture === 'clip',
      side,
      value.frameSeat,
      value.cableRadius,
    )
    const scale = Math.min(41 / (host.width + 0.15), 23 / (host.height + 0.15))
    return buildCable({ ...value, ...path }, undefined, nodes)
      .map((p, i) => {
        const project = (axis: number[]) =>
          axis.reduce((sum, v, k) => sum + (p[k]! - position[k]!) * v, 0) * scale
        return (
          (i ? 'L' : 'M') +
          (24 + side * project(axes[0])).toFixed(2) +
          ' ' +
          (14 - project(axes[1])).toFixed(2)
        )
      })
      .join(' ')
  }
  const range = frameRange(value)
  const section = typeof range === 'object' ? range : undefined
  const full = fullFrame(nodes, host, value)
  const track = frameTrack(full.path)
  const { total } = track
  const customize = () => {
    if (section) return
    const top = full.parts.indexOf('top')
    const start = range === 'top' && top >= 0 ? track.spans[top]!.start / total : 0
    const last = range === 'top' ? full.parts.lastIndexOf('top') : full.parts.lastIndexOf('right')
    const end = last >= 0 ? track.spans[last]!.end / total : 1
    choose({ start, end: full.path.closed && end >= 0.998 ? 0.75 : end })
  }
  const options = [
    { key: 'outline', label: t('整圈', 'Loop') },
    { key: 'three', label: t('三边', 'Sides') },
    { key: 'top', label: t('上沿', 'Top') },
  ] as const
  const visible = options.slice(host.type === 'door' ? 1 : 0).map((o) => ({ ...o, d: icon(o.key) }))
  return (
    <div className="space-y-1.5" data-frame-range="">
      <fieldset
        className="flex min-w-0 gap-1 border-0 p-0"
        aria-label={t('沿框范围', 'Frame coverage')}
      >
        {visible.map(({ key, label, d }) => (
          <button
            key={key}
            type="button"
            className={
              buttonClass + ' flex-col py-1.5 focus-visible:ring-2 focus-visible:ring-ring'
            }
            aria-pressed={key === frameRange(value)}
            onClick={() => choose(key)}
          >
            <svg
              width="48"
              height="28"
              viewBox="0 0 48 28"
              aria-hidden="true"
              fill="none"
              stroke="currentColor"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d={visible[0]!.d} opacity="0.27" />
              <path d={d} strokeWidth="1.4" />
              <path d={d} strokeWidth="3" strokeDasharray="0.01 6" />
            </svg>
            {label}
          </button>
        ))}
        <button
          type="button"
          className={buttonClass + ' flex-col py-1.5'}
          aria-pressed={!!section}
          onClick={customize}
        >
          <svg
            width="44"
            height="28"
            viewBox="0 0 48 28"
            fill="none"
            stroke="currentColor"
            aria-hidden="true"
          >
            <path d={visible[0]!.d} opacity=".27" />
            <path
              d={icon(section ?? 'three')}
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeDasharray="3 2"
            />
          </svg>
          {t('自定义', 'Custom')}
        </button>
      </fieldset>
      {section &&
        (['start', 'end'] as const).map((key) => {
          const set = (v: number) => choose(moveFrameEnd(section, key, v / total, full.path.closed))
          return (
            <LightSlider
              key={key}
              label={key === 'start' ? t('起点', 'Start') : t('终点', 'End')}
              unit="m"
              value={section[key] * total}
              min={0}
              max={total}
              step={0.01}
              precision={2}
              onChange={set}
              onCommit={set}
            />
          )
        })}
    </div>
  )
}

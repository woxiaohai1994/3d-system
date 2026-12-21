'use client'
import { type FenceNode, useScene } from '@pascal-app/core'
import { Minus, Plus, RotateCcw } from 'lucide-react'
import { useMemo } from 'react'
import { Vector3 } from 'three'
import { surfaceOffset } from './bulb-shape'
import { useText } from './controls'
import type { RailSeat } from './fence-guide'
import { type RailRun, railTrack } from './rail-run'
import type { LightSettings } from './schema'

export function RailRunControls({
  host,
  value,
  seat,
  apply,
  chip,
}: {
  host: FenceNode
  value: LightSettings
  seat: RailSeat
  apply: (seat: RailSeat) => void
  chip: string
}) {
  const t = useText()
  const nodes = useScene((s) => s.nodes)
  const track = useMemo(() => {
    try {
      return railTrack(
        nodes,
        host,
        seat,
        value.cableRadius,
        Math.max(0.04, surfaceOffset(value, new Vector3(0, 0, 1))),
      )
    } catch {
      return
    }
  }, [nodes, host, seat, value])
  if (!track) return null
  const { connected, closed, run, extent } = track
  const update = (patch: Partial<RailRun>) => apply({ ...seat, run: { ...run, ...patch } })
  const mode = (all: boolean) => update({ all, portion: 1, shift: 0 })
  const spacing =
    value.fixture === 'icicle' || value.fixture === 'curtain' ? value.dropSpacing : value.spacing
  const phase = run.phase && !closed
  const min = phase ? -spacing / 2 : track.min,
    max = phase ? spacing / 2 : track.max
  const move = (amount: number) => update({ shift: run.shift + amount })
  const cm = Math.round(run.shift * 100)
  const label = run.phase ? t('移动灯位', 'Lamp offset') : t('沿杆移动', 'Slide rail')
  return (
    <div className="space-y-2" data-rail-run="">
      {connected && (
        <div className="grid grid-cols-2 gap-1">
          <button
            type="button"
            className={chip}
            aria-pressed={!run.all}
            onClick={() => mode(false)}
          >
            {t('这一边', 'This side')}
          </button>
          <button type="button" className={chip} aria-pressed={run.all} onClick={() => mode(true)}>
            {closed ? t('整圈', 'Loop') : t('全部相连', 'Connected rails')}
          </button>
        </div>
      )}
      <label className="flex items-center gap-2 text-xs">
        {t('覆盖长度', 'Length')}
        <input
          type="range"
          className="min-w-0 flex-1 accent-primary"
          min={Math.max(1, Math.ceil(run.portion / extent))}
          max={100}
          step={1}
          aria-label={t('覆盖长度', 'Covered length')}
          aria-valuetext={extent.toFixed(2) + ' m'}
          value={run.portion * 100}
          onChange={(e) =>
            update({ portion: Number(e.target.value) / 100, shift: run.phase ? 0 : run.shift })
          }
        />
        <span className="min-w-12 text-right tabular-nums">{extent.toFixed(2)} m</span>
      </label>
      <div className="flex items-center gap-1">
        <span className="mr-auto text-xs">{label}</span>
        <button
          type="button"
          className={chip}
          disabled={!phase && !closed && run.shift <= min + 0.00001}
          aria-label={t('后退一厘米', 'Back 1 cm')}
          onClick={() => move(-0.01)}
        >
          <Minus className="mx-auto size-3.5" />
        </button>
        <output className="min-w-14 text-center text-xs tabular-nums">
          {cm > 0 ? '+' : ''}
          {cm} cm
        </output>
        <button
          type="button"
          className={chip}
          disabled={!phase && !closed && run.shift >= max - 0.00001}
          aria-label={t('前进一厘米', 'Forward 1 cm')}
          onClick={() => move(0.01)}
        >
          <Plus className="mx-auto size-3.5" />
        </button>
        <button
          type="button"
          className={chip}
          aria-label={t('回到起点', 'Return to start')}
          onClick={() => update({ shift: 0 })}
        >
          <RotateCcw className="mx-auto size-3.5" />
        </button>
      </div>
      <input
        type="range"
        className="block h-3 w-full accent-emerald-500"
        min={min}
        max={max}
        step="any"
        aria-label={label}
        aria-valuetext={cm + ' cm'}
        value={run.shift}
        onKeyDown={(e) => {
          if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return
          e.preventDefault()
          e.stopPropagation()
          if (e.key === 'Home' || e.key === 'End') update({ shift: e.key === 'Home' ? min : max })
          else move(e.key === 'ArrowLeft' ? -0.01 : 0.01)
        }}
        onChange={(e) => update({ shift: Number(e.currentTarget.value) })}
      />
    </div>
  )
}

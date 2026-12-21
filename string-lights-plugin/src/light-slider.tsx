'use client'

import { useRef, useState } from 'react'

// Keep pointer drags in the live preview. A drag is one undoable scene edit.
export function LightSlider({
  label,
  hideLabel,
  mixed = false,
  value,
  min,
  max,
  unit = '',
  step,
  precision,
  onChange,
  onCommit,
}: {
  label: string
  hideLabel?: boolean
  mixed?: boolean
  value: number
  min: number
  max: number
  unit?: string
  step: number
  precision: number
  onChange: (v: number) => void
  onCommit: (v: number) => void
}) {
  const [drag, show] = useState<number>()
  const active = useRef(false)
  const latest = useRef<number | undefined>(undefined)
  const shown = drag ?? value
  const empty = mixed && drag === undefined
  const display = empty ? '' : shown.toFixed(precision)
  const pct = Math.max(0, Math.min(100, ((shown - min) * 100) / (max - min)))
  function finish() {
    if (!active.current) return
    active.current = false
    show(undefined)
    if (latest.current !== undefined) onCommit(latest.current)
    latest.current = undefined
  }
  return (
    <div className="flex min-h-7 items-center gap-2 text-xs">
      {!hideLabel && <span className="shrink-0">{label}</span>}
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={shown}
        aria-label={label}
        aria-valuetext={shown.toFixed(precision) + unit}
        className="h-5 min-w-8 flex-1 cursor-pointer appearance-none rounded-md bg-transparent outline-none focus-visible:ring-2 focus-visible:ring-violet-400 [&::-webkit-slider-thumb]:size-3 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-violet-400 [&::-webkit-slider-thumb]:shadow-sm"
        style={{
          background:
            'linear-gradient(to right,#a68afb ' +
            pct +
            '%,var(--border) ' +
            pct +
            '%) center / 100% 4px no-repeat',
        }}
        onPointerDown={(e) => {
          active.current = true
          e.currentTarget.setPointerCapture(e.pointerId)
        }}
        onChange={(e) => {
          const v = Number(e.target.value)
          if (active.current) {
            latest.current = v
            show(v)
            onChange(v)
          } else onCommit(v)
        }}
        onPointerUp={finish}
        onLostPointerCapture={finish}
        onBlur={finish}
        onKeyDown={(e) => e.stopPropagation()}
      />
      <label className="flex h-7 items-center rounded-md bg-secondary px-1.5 text-muted-foreground focus-within:ring-1 focus-within:ring-violet-400">
        <input
          className="w-10 bg-transparent text-right tabular-nums text-foreground outline-none"
          aria-label={label + ' (' + (unit || '#') + ')'}
          key={display}
          placeholder={empty ? '—' : undefined}
          defaultValue={display}
          inputMode="decimal"
          onFocus={(e) => e.target.select()}
          onKeyDown={(e) => {
            e.stopPropagation()
            if (e.key === 'Escape') e.currentTarget.value = display
            if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur()
          }}
          onBlur={(e) => {
            const el = e.target
            const v = Number(el.value.trim().replace(',', '.'))
            const valid = !!el.value.trim() && Number.isFinite(v)
            const next = valid ? Math.min(max, Math.max(min, Number(v.toFixed(precision)))) : value
            el.value = empty ? '' : next.toFixed(precision)
            if (valid && (empty || next !== Number(display))) onCommit(next)
          }}
        />
        {unit && <span className="ml-0.5">{unit}</span>}
      </label>
    </div>
  )
}

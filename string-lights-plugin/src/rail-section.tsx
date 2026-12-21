'use client'
import { type FenceNode, getFenceProfile, openSectionPoint } from '@pascal-app/core'
import type { PointerEvent } from 'react'
import { useText } from './controls'
import { type RailSeat, sideSeat } from './fence-guide'
import { RailRunControls } from './rail-run-controls'
import type { LightSettings } from './schema'

const bound = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v))
const corner = 8,
  left = 43,
  right = 207,
  top = 25,
  depth = 59
const sign = (x: number) => (x < 0 ? -1 : 1)
function at(x: number, y: number) {
  const side = sign(x - 125)
  const dx = Math.max(0, Math.abs(x - 125) - 82),
    dy = Math.max(0, top - y)
  if (y >= top && Math.abs(x - 125) + y - top >= 82)
    return side * (2 + bound((y - top) / depth, 0, 1))
  if (dx > 0) return side * (1 + (Math.atan2(dx, dy) * 2) / Math.PI)
  return bound((x - 125) / 82, -1, 1)
}

export function RailSection({
  host,
  inside,
  value,
  apply,
  chip,
}: {
  host: FenceNode
  inside?: number
  value: LightSettings
  apply: (seat: RailSeat) => void
  chip: string
}) {
  const t = useText()
  const seat = value.railSeat ?? sideSeat(host, value.fenceSide ?? 1)
  const { railDepth, topRailHeight } = getFenceProfile(host)
  const direction = inside ?? 1
  const cross = -seat.cross * direction
  const distance = Math.abs(cross)
  const dot = openSectionPoint(right - left, depth, cross, corner)
  const side = (s: number) =>
    inside
      ? s < 0
        ? t('内侧', 'Inside')
        : t('外侧', 'Outside')
      : s < 0
        ? t('A 侧', 'Side A')
        : t('B 侧', 'Side B')
  const face = distance <= 1 ? t('顶面', 'Top') : side(cross)
  const detail =
    distance <= 1
      ? cross === 0
        ? t('正中间', 'Centre')
        : t('偏向', 'Toward ') + side(cross) + ' ' + Math.round(railDepth * distance * 500) + ' mm'
      : distance < 2
        ? t('绕过上棱', 'Corner')
        : t('距上棱 ', 'Below top ') + Math.round(topRailHeight * (distance - 2) * 1000) + ' mm'
  const move = (v: number) => apply({ ...seat, cross: -direction * bound(v, -3, 3) })
  const slide = (e: PointerEvent<SVGSVGElement>) => {
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
    const screen = e.currentTarget.getScreenCTM()
    if (!screen) return
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(screen.inverse())
    move(at(p.x, p.y))
  }
  const maxInset = Math.min(3, value.cableRadius * 1000)
  return (
    <div className="space-y-2" data-light-section="">
      <RailRunControls host={host} seat={seat} value={value} apply={apply} chip={chip} />
      <div className="flex items-center justify-between text-xs">
        <span>{t('横杆截面', 'Rail section')}</span>
        <span className="text-muted-foreground">{t('拖动绿点换面', 'Drag to wrap')}</span>
      </div>
      <input
        type="range"
        min={-3}
        max={3}
        step={0.01}
        value={cross}
        onChange={(e) => move(Number(e.target.value))}
        className="peer sr-only"
        aria-label={t('绕横杆移动整串', 'Move around rail')}
        aria-valuemin={-3}
        aria-valuemax={3}
        aria-valuenow={cross}
        aria-valuetext={face + ' ' + detail}
        onKeyDown={(e) => {
          if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key))
            return
          e.preventDefault()
          e.stopPropagation()
          const step =
            distance <= 1 ? 0.002 / railDepth : distance < 2 ? 0.12 : 0.001 / topRailHeight
          const dir =
            e.key === 'ArrowRight'
              ? 1
              : e.key === 'ArrowLeft'
                ? -1
                : (e.key === 'ArrowUp' ? -1 : 1) * sign(cross)
          move(e.key === 'Home' ? -3 : e.key === 'End' ? 3 : cross + dir * step)
        }}
      />
      <svg
        viewBox="0 0 250 99"
        aria-hidden="true"
        className="w-full touch-none cursor-grab rounded-xl bg-foreground/5 active:cursor-grabbing peer-focus-visible:ring-2"
        onPointerDown={(e) => {
          if (e.button !== 0) return
          e.preventDefault()
          e.stopPropagation()
          e.currentTarget.setPointerCapture(e.pointerId)
          slide(e)
        }}
        onPointerMove={slide}
        onPointerUp={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) {
            slide(e)
            e.currentTarget.releasePointerCapture(e.pointerId)
          }
        }}
      >
        <path d="M91 84h68v15H91z" fill="currentColor" opacity=".13" />
        <rect
          x={left}
          y={top}
          width={right - left}
          height={depth}
          rx="3"
          fill="currentColor"
          opacity=".1"
        />
        <path d="M43 84H207" stroke="currentColor" opacity=".22" strokeDasharray="4 4" />
        <path
          d="M35 84V25A8 8 0 0 1 43 17H207A8 8 0 0 1 215 25V84"
          fill="none"
          stroke="#17b897"
          strokeWidth="3"
          strokeLinecap="round"
        />
        <g textAnchor="middle" fill="currentColor" className="select-none">
          <text x="125" y="51" fontSize="14" fontWeight="600">
            {face}
          </text>
          <text x="125" y="70" fontSize="12" opacity=".82">
            {detail}
          </text>
        </g>
        <g transform={'translate(' + (125 + dot.x) + ' ' + (top - dot.y) + ')'}>
          <circle r="14" fill="#32caa7" opacity=".22" />
          <circle r="8" stroke="white" strokeWidth="2" fill="#16ac8f" />
          <circle r="2.5" fill="white" />
        </g>
      </svg>
      <div className="grid grid-cols-3 gap-1">
        {[-1, 0, 1].map((s) => (
          <button
            type="button"
            className={chip}
            key={s}
            aria-pressed={s === 0 ? distance <= 1 : distance > 1 && s === sign(cross)}
            onClick={() =>
              move(s === 0 ? 0 : s * (distance >= 2 ? distance : sideSeat(host, 1).cross))
            }
          >
            {s === 0 ? t('顶面', 'Top') : side(s)}
          </button>
        ))}
      </div>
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
          {Math.min(maxInset, seat.inset * 1000).toFixed(1)} mm
        </span>
      </label>
    </div>
  )
}

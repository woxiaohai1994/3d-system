'use client'
import { useState } from 'react'
import { pathPointDistance } from '@pascal-app/core'
import { useText } from './controls'
import { LightSlider } from './light-slider'
import {
  customProfile,
  formAllowed,
  lineRange,
  maxRepeats,
  profileKnots,
  straightForm,
  type LineForm,
  moveKnot,
  trimLine,
} from './line-form'
import type { LightSettings } from './schema'

type Patch = (patch: Partial<LightSettings>) => void
export function LineFormControls({
  value: n,
  apply,
  preview,
  chip,
}: {
  value: LightSettings
  apply: Patch
  preview: Patch
  chip: string
}) {
  const t = useText()
  const [index, pick] = useState(1)
  if (!formAllowed(n)) return null
  const f: LineForm =
    n.lineForm ??
    (n.curve === 'sag' ? { ...straightForm, kind: 'drape', depth: n.sag } : straightForm)
  const { kind } = f
  const { from, to, sites } = lineRange(n, f)
  const limit = maxRepeats(kind, sites)
  const wave = kind === 'wave'
  const repeated = wave || kind === 'swag' || kind === 'zigzag'
  const trim = !n.closed && n.points.length === 2 && !n.frameRange && !n.boundary && !n.railSeat
  const length = trim ? pathPointDistance(n.points[0]!, n.points[1]!) : 0
  const profile = profileKnots(f, sites)
  const current = Math.min(index, profile.length - 2)
  const knot = profile[current]
  const slider = (
    label: string,
    unit: string,
    min: number,
    max: number,
    value: number,
    change: (v: number) => LineForm,
    step = 1,
  ) =>
    max > min && (
      <LightSlider
        label={label}
        unit={unit}
        min={min}
        max={max}
        step={step}
        precision={step < 1 ? 2 : 0}
        value={value}
        onChange={(v) => preview({ lineForm: change(v) })}
        onCommit={(v) => apply({ lineForm: change(v) })}
      />
    )
  return (
    <div className="space-y-1.5" data-line-form="">
      <div className="flex items-center justify-between text-xs">
        <strong>{t('造型', 'Shape')}</strong>
        {n.lineStations && (
          <button
            type="button"
            className="rounded-md bg-secondary px-2 py-1 aria-pressed:bg-violet-400/15 aria-pressed:text-violet-500 dark:aria-pressed:text-violet-200"
            aria-pressed={f.snap}
            onClick={() => apply({ lineForm: { ...f, snap: !f.snap } })}
          >
            {t('吸附挂点', 'Snap supports')}
          </button>
        )}
      </div>
      <FormPicker
        kind={kind}
        chip={chip}
        onPick={(key) => {
          if (n.lineForm && key === kind) return
          pick(1)
          apply({
            lineForm:
              key === 'custom' ? customProfile(f, sites) : { ...f, kind: key, knots: undefined },
          })
        }}
      />
      {repeated &&
        !f.knots &&
        slider(
          wave ? t('波数', 'Waves') : t('跨数', 'Spans'),
          '',
          1,
          limit,
          Math.min(f.count, limit),
          (count) => ({ ...f, count }),
        )}
      {!!n.lineForm &&
        kind !== 'straight' &&
        kind !== 'custom' &&
        !f.knots &&
        slider(
          wave ? t('振幅', 'Amplitude') : t('下垂深度', 'Depth'),
          'cm',
          1,
          Math.max(100, Math.ceil(f.depth * 100)),
          f.depth * 100,
          (v) => ({ ...f, depth: v / 100 }),
        )}
      {length > 0.02 && (
        <>
          {slider(
            t('起点', 'Start'),
            'm',
            0,
            length,
            from * length,
            (v) => trimLine(f, n, 'from', v / length),
            0.01,
          )}
          {slider(
            t('终点', 'End'),
            'm',
            0,
            length,
            to * length,
            (v) => trimLine(f, n, 'to', v / length),
            0.01,
          )}
        </>
      )}
      {(kind === 'custom' || !!f.knots) && knot && profile.length > 2 && (
        <>
          <div className="flex items-center gap-2 text-xs">
            <button
              type="button"
              className={chip}
              disabled={current <= 1}
              onClick={() => pick(current - 1)}
            >
              {t('上一点', 'Previous')}
            </button>
            {t('控制点', 'Point')} {current}
            <button
              type="button"
              className={chip}
              disabled={current >= profile.length - 2}
              onClick={() => pick(current + 1)}
            >
              {t('下一点', 'Next')}
            </button>
          </div>
          {slider(t('位置', 'Position'), '%', 0, 100, knot.t * 100, (v) =>
            moveKnot(f, sites, current, v / 100, knot.y),
          )}
          {slider(t('高低', 'Height'), 'cm', -100, 100, knot.y * 100, (v) =>
            moveKnot(f, sites, current, knot.t, v / 100),
          )}
        </>
      )}
      {!!f.knots && (
        <button
          type="button"
          className={chip + ' w-full'}
          onClick={() => {
            pick(1)
            apply({ lineForm: { ...f, knots: undefined } })
          }}
        >
          {t('重置控制点', 'Reset points')}
        </button>
      )}
    </div>
  )
}

export function FormPicker({
  kind,
  chip,
  onPick,
}: {
  kind?: LineForm['kind']
  chip: string
  onPick: (key: LineForm['kind']) => void
}) {
  const t = useText()
  const options: [LineForm['kind'], string, string][] = [
    ['straight', t('直线', 'Straight'), 'M2 6H54'],
    ['drape', t('自然垂挂', 'Drape'), 'M2 3 Q28 25 54 3'],
    [
      'swag',
      t('连续垂挂', 'Swags'),
      'M2 3 Q10 22 18 5 Q19 3 20 5 Q28 22 36 5 Q37 3 38 5 Q46 22 54 3',
    ],
    ['wave', t('波浪', 'Wave'), 'M2 9 Q8.5 -4 15 9 T28 9 T41 9 T54 9'],
    [
      'zigzag',
      t('圆角折线', 'Zigzag'),
      'M2 3 L13 13 Q15 15 17 13 L26 4 Q28 2 30 4 L39 13 Q41 15 43 13 L54 3',
    ],
    ['custom', t('自定义', 'Custom'), 'M2 11 C11 -3 14 4 24 11 S45 14 54 4'],
  ]
  return (
    <div className="grid grid-cols-3 gap-1">
      {options.map(([key, label, path]) => (
        <button
          type="button"
          key={key}
          className={chip + ' flex-col gap-0.5 py-1.5'}
          aria-pressed={kind === key}
          onClick={() => onPick(key)}
        >
          <svg width="48" height="16" viewBox="0 0 56 18" fill="none" aria-hidden="true">
            <path
              d={path}
              fill="none"
              stroke="currentColor"
              strokeWidth="1.7"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          {label}
        </button>
      ))}
    </div>
  )
}

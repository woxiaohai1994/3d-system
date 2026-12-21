'use client'
import { useScene } from '@pascal-app/core'
import { nearestSurfaceEdges } from '@pascal-app/editor/surfaces'
import { type MouseEvent, useMemo, useState } from 'react'
import { Vector3 } from 'three'
import type { Boundary } from './boundary-layout'
import { useText } from './controls'
import { switchInstallView } from './install-view'
import { eaveChoices, nextEave } from './eave-choices'
import { makeLayout } from './layout'
import { comparisonEaves, roofIslands, roofRuns } from './roof-perimeter'
import { setDraft, useLightDraft } from './store'

type Islands = ReturnType<typeof roofIslands>
function RoofChoices({
  islands,
  active,
  choose,
}: {
  islands: Islands
  active: Islands[number]['runs']
  choose: (id: string) => void
}) {
  const t = useText()
  const outlines = islands.map(({ runs }) => {
    const pts = runs.map(
      ({ a: [x, z], host }) => [x - z, (x + z) * 0.42 - host.base * 1.4] as const,
    )
    const heights = runs.map(({ host }) => host.base)
    return { runs, pts, height: Math.min(...heights) }
  })
  const x = outlines.flatMap(({ pts }) => pts.map((p) => p[0]))
  const y = outlines.flatMap(({ pts }) => pts.map((p) => p[1]))
  const scale = Math.min(
    38 / (Math.max(...x) - Math.min(...x)),
    28 / (Math.max(...y) - Math.min(...y)),
  )
  const cx = (Math.max(...x) + Math.min(...x)) / 2
  const cy = (Math.max(...y) + Math.min(...y)) / 2
  const pair = outlines.length === 2 && Math.abs(outlines[0]!.height - outlines[1]!.height) > 0.01
  return (
    <fieldset
      aria-label={t('选择屋面', 'Choose roof section')}
      className="grid min-w-0 grid-cols-2 gap-1.5"
    >
      {outlines.map(({ runs, height }, i) => {
        const id = runs[0]!.host.s.id
        return (
          <button
            key={id}
            type="button"
            className="flex min-h-11 items-center justify-center gap-1 rounded-lg border border-border/60 bg-secondary px-1 text-xs font-medium hover:bg-accent aria-pressed:border-violet-400 aria-pressed:bg-violet-400/15 aria-pressed:text-violet-700 dark:aria-pressed:text-violet-200"
            aria-pressed={runs === active}
            onClick={() => {
              if (runs !== active) choose(id)
            }}
          >
            <svg viewBox="0 0 44 34" width="40" height="34" aria-hidden="true">
              {outlines.map(({ pts, runs: part }) => (
                <polygon
                  key={part[0]!.key}
                  points={pts
                    .map(([u, v]) => [22 + (u - cx) * scale, 17 + (v - cy) * scale])
                    .join(' ')}
                  fill="currentColor"
                  fillOpacity={part === runs ? 0.22 : 0.03}
                  stroke="currentColor"
                  strokeLinejoin="round"
                  strokeWidth={part === runs ? 2.2 : 1}
                  strokeOpacity={part === runs ? 1 : 0.38}
                />
              ))}
            </svg>
            {pair
              ? height > outlines[1 - i]!.height
                ? t('上层屋檐', 'Upper')
                : t('下层屋檐', 'Lower')
              : t('屋檐 ' + (i + 1), 'Roof ' + (i + 1))}
          </button>
        )
      })}
    </fieldset>
  )
}

export function EaveSelector({
  id,
  boundary,
  select,
}: {
  id: string
  boundary: Boundary
  select: (patch: Partial<Boundary>, id?: string) => void
}) {
  const t = useText()
  const [hover, highlight] = useState<number>()
  const nodes = useScene((s) => s.nodes)
  const settings = useLightDraft((d) => d.settings)
  const edits = useLightDraft((d) => d.eaveEdits)
  const { islands, runs, parts, compare } = useMemo(() => {
    // A roof can disappear while the installation draft is closing.
    try {
      const islands = roofIslands(nodes, id, boundary.sections)
      const runs = roofRuns(nodes, id, islands)
      const parts = eaveChoices(nodes, id, runs, settings, edits)
      return {
        islands,
        runs,
        parts,
        compare: islands.length > 1 || comparisonEaves(nodes, id).length > 0,
      }
    } catch {
      return { islands: [], runs: [], parts: undefined, compare: false }
    }
  }, [nodes, id, boundary.sections, settings, edits])
  const skipped = useMemo(
    () =>
      settings.fixture === 'clip' && settings.clipMount !== 'plate' && runs.length
        ? makeLayout(settings, nodes).skippedClips
        : 0,
    [settings, nodes, runs],
  )
  if (!runs.length || !parts) return null
  const cut = parts.some(
    ({ intervals }) => intervals.length !== 1 || intervals[0]![1] - intervals[0]![0] < 1 - 1e-6,
  )
  const xs = runs.map((r) => r.a[0]),
    zs = runs.map((r) => r.a[1])
  const w = Math.max(...xs) - Math.min(...xs),
    h = Math.max(...zs) - Math.min(...zs)
  const scale = Math.min(130 / w, 96 / h)
  const points = runs.map(({ a }) => [
    80 + (a[0] - Math.min(...xs) - w / 2) * scale,
    62 + (a[1] - Math.min(...zs) - h / 2) * scale,
  ])
  const visible = runs.map((_, i) => {
    const a = points[i]!,
      b = points[(i + 1) % points.length]!
    const at = (u: number) => [a[0]! + (b[0]! - a[0]!) * u, a[1]! + (b[1]! - a[1]!) * u] as const
    const intervals = parts[i]!.intervals
    return intervals.map(([from, to]) => ({
      start: at(from),
      end: at(to),
      mid: at((from + to) / 2),
      from,
      size: to - from,
    }))
  })
  const next = nextEave(parts, settings)
  const count = visible.filter((v) => v.length).length
  // Short returns can sit under an adjacent button's enlarged hit area.
  // Match the nearest visible edge for both feedback and activation.
  const nearest = (event: MouseEvent<HTMLButtonElement>, fallback: number, partIndex: number) => {
    const part = visible[fallback]![partIndex]!
    const initial = { edge: fallback, contact: part.from + part.size / 2 }
    const svg = event.currentTarget.closest('svg')
    const matrix = svg?.getScreenCTM()
    if (!matrix || (event.detail === 0 && event.type === 'click')) return initial
    const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse())
    const edges = visible.flatMap((parts, edge) =>
      parts.map((part) => ({
        edge,
        contact: part.from + part.size / 2,
        points: [
          [...part.start, 0],
          [...part.end, 0],
        ] as const,
      })),
    )
    const choice = nearestSurfaceEdges(edges, new Vector3(p.x, p.y, 0))[0]?.edge
    return choice ? { edge: choice.edge, contact: choice.contact } : initial
  }
  const loop = boundary.range === 'loop',
    active = boundary.edge % runs.length
  const lengths = runs.map(
    (_, i) => parts[i]!.length * visible[i]!.reduce((sum, p) => sum + p.size, 0),
  )
  return (
    <>
      {islands.length > 1 && (
        <RoofChoices islands={islands} active={runs} choose={(key) => select({}, key)} />
      )}
      <fieldset
        aria-label={t('屋檐俯视图', 'Eaves from above')}
        className="flex min-w-0 items-center gap-2 rounded-lg border-0 bg-secondary px-2"
      >
        <svg className="min-w-0 flex-1" height="124" viewBox="0 0 160 124">
          <title>{t('点边预览单边安装', 'Select an edge to preview this run')}</title>
          <polygon points={points.join(' ')} fill="currentColor" opacity=".065" />
          {runs.map(({ key }, i) => {
            const a = points[i]!,
              b = points[(i + 1) % points.length]!,
              portions = visible[i]!,
              on = portions.length > 0 && (loop || i === active)
            const path = portions.map((p) => 'M' + p.start + 'L' + p.end).join(' ')
            const marker = portions.reduce(
              (best, p) => (p.size > best.size ? p : best),
              portions[0]!,
            )?.mid
            const dx = b[0]! - a[0]!,
              dy = b[1]! - a[1]!
            const len = Math.hypot(dx, dy)

            return (
              <g key={key} className="group">
                {cut && (
                  <path
                    d={'M' + a + 'L' + b}
                    pointerEvents="none"
                    fill="none"
                    stroke="currentColor"
                    strokeDasharray="3 3"
                    opacity=".48"
                  />
                )}
                {portions.map(({ from, size }, partIndex) => {
                  const buttonWidth = Math.max(12, len * size - 2)
                  return (
                    <foreignObject
                      key={from}
                      width={buttonWidth}
                      height={20}
                      x={len * from + (len * size - buttonWidth) / 2}
                      y={-10}
                      transform={
                        'translate(' + a + ') rotate(' + (Math.atan2(dy, dx) * 180) / Math.PI + ')'
                      }
                    >
                      <button
                        type="button"
                        className="block h-full w-full cursor-pointer rounded bg-transparent focus-visible:bg-foreground/15"
                        tabIndex={0}
                        aria-pressed={on}
                        aria-label={
                          t('选择第 ' + (i + 1) + ' 条屋檐', 'Choose eave ' + (i + 1)) +
                          ' · ' +
                          (parts[i]!.length * size).toFixed(2) +
                          ' m'
                        }
                        onPointerMove={(event) => highlight(nearest(event, i, partIndex).edge)}
                        onPointerLeave={() => highlight(undefined)}
                        onClick={(event) =>
                          select({
                            range: 'edge',
                            ...nearest(event, i, partIndex),
                          })
                        }
                      />
                    </foreignObject>
                  )
                })}
                <path
                  d={path}
                  pointerEvents="none"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={on ? 4 : 2}
                  strokeLinecap="round"
                  className={
                    (hover === i
                      ? 'text-amber-600 dark:text-amber-300'
                      : on
                        ? 'text-violet-600 dark:text-violet-300'
                        : 'text-muted-foreground') + ' group-has-[:focus-visible]:text-amber-500'
                  }
                />
                {on && marker && (
                  <circle
                    pointerEvents="none"
                    cx={marker[0]}
                    cy={marker[1]}
                    r={3.5}
                    stroke="currentColor"
                    className="text-violet-700 dark:text-violet-300"
                    fill="#fef3c7"
                  />
                )}
              </g>
            )
          })}
        </svg>
        <div className="w-[84px] shrink-0 space-y-1 text-xs">
          <div className="font-medium">
            {loop
              ? cut
                ? t('外露 · ' + count + ' 边', count + ' exposed')
                : t('整圈 · ' + runs.length + ' 边', runs.length + ' edges')
              : t('第 ' + (active + 1) + ' 边', 'Edge ' + (active + 1))}
          </div>
          <div className="text-muted-foreground">
            {loop
              ? cut
                ? t(
                    count ? '虚线不可单装' : '无可选单边',
                    count ? 'Dashed · no single run' : 'No single run',
                  )
                : t('点选任一边', 'Pick an edge')
              : t('水平长 ', 'Plan ') + lengths[active]!.toFixed(2) + ' m'}
          </div>
          {compare && (
            <button
              type="button"
              className="min-h-8 rounded-lg border border-border bg-background px-2 text-xs font-medium hover:bg-accent"
              onClick={() => switchInstallView('roofs')}
            >
              {t('对照屋面', 'Compare roofs')}
            </button>
          )}
        </div>
      </fieldset>
      {!loop && next && (
        <button
          type="button"
          className="w-full min-h-8 rounded-lg border border-border/60 bg-secondary text-xs font-medium hover:bg-accent"
          onClick={() => select(next)}
        >
          {t('切换到下一边', 'Next edge')}
        </button>
      )}
      {!!skipped && (
        <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
          <span>{t(skipped + ' 处夹不住，已留空', skipped + ' clips omitted')}</span>
          <button
            type="button"
            onClick={() => setDraft({ clipMount: 'plate' })}
            className="min-h-8 rounded-lg bg-secondary px-2 font-medium hover:bg-accent"
          >
            {t('改用贴板', 'Use plates')}
          </button>
        </div>
      )}
    </>
  )
}

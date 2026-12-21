'use client'
import { SliderControl } from '@pascal-app/editor'
import { nearestSurfaceEdges } from '@pascal-app/editor/surfaces'
import { useViewer } from '@pascal-app/viewer'
import { useThree } from '@react-three/fiber'
import { Minus, Plus, RotateCcw } from 'lucide-react'
import { useMemo } from 'react'
import { Vector3 } from 'three'
import type { Boundary } from './boundary-layout'
import { useText } from './controls'
import { readItemRim, rimPath } from './item-rim'
import { adjustRim } from './quick-install'
import { alongPointer, SurfaceGrip } from './rail-grip'
import type { LightSettings, Vec3 } from './schema'
import { useLightDraft } from './store'

type Props = { id: string; value: LightSettings }
function pathFor(surface: ReturnType<typeof readItemRim>, value: LightSettings) {
  const { edge, distance } = value.boundary!
  return rimPath(surface, edge, distance)
}

export function RimGrip({ id, value }: Props) {
  const levelId = useViewer((s) => s.selection.levelId)
  const { camera, size } = useThree()
  const seat = value.boundary?.rim
  if (!levelId || !seat || seat.open) return null
  const move = (shift: number) => adjustRim(id, { shift })
  const read = () => readItemRim(id, levelId, value.boundary?.taut)
  return (
    <SurfaceGrip
      start={(point) => {
        const surface = read()
        const { points, perimeter } = pathFor(surface, value)
        const projected = alongPointer(
          camera,
          size,
          point.applyMatrix4(surface.toLevel),
          [points],
          surface.toLevel.clone().invert(),
        )
        return {
          move: (dx, dy) => move(seat.shift + projected(dx, dy) / perimeter),
          cancel: () => move(seat.shift),
        }
      }}
      step={(key) => {
        if (key === 'Home' || key === 'End') return move(key === 'Home' ? 0 : 0.5)
        move(seat.shift + (key === 'ArrowRight' ? 0.01 : -0.01) / pathFor(read(), value).perimeter)
      }}
    />
  )
}

export function RimControls({
  id,
  value,
  select,
  chip,
}: Props & { select: (p: Partial<Boundary>) => void; chip: string }) {
  const t = useText()
  const level = useViewer((s) => s.selection.levelId)
  const surface = useMemo(() => {
    if (!level || value.boundary?.rim?.open) return
    try {
      return readItemRim(id, level, value.boundary?.taut)
    } catch {
      return
    }
  }, [id, level, value.boundary?.taut, value.boundary?.rim?.open])
  const boundary = value.boundary!
  const seat = boundary.rim
  const set = (patch: Partial<NonNullable<Boundary['rim']>>) => {
    try {
      adjustRim(id, patch)
    } catch (error) {
      useLightDraft.setState({ error: error instanceof Error ? error.message : String(error) })
    }
  }
  const maxInset = Math.min(3, value.cableRadius * 1000)
  const inset = seat && (
    <SliderControl
      label={t('压入', 'Inset')}
      value={Math.min(maxInset, seat.inset * 1000)}
      min={0}
      max={maxInset}
      step={0.1}
      precision={1}
      unit="mm"
      onChange={(v) => set({ inset: v / 1000 })}
    />
  )
  if (seat?.open) return <div data-rim-controls="">{inset}</div>
  if (!surface || !seat)
    return (
      <button
        className={chip + ' w-full'}
        type="button"
        onClick={() => select({ rim: { shift: 0, inset: 0 } })}
      >
        {t('贴到真实外沿', 'Fit to surface')}
      </button>
    )
  const path = pathFor(surface, value)
  const { points, perimeter } = path
  const positions = points.map(([x, , z]) => [x, z] as const)
  const xs = positions.map((p) => p[0]),
    zs = positions.map((p) => p[1])
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2,
    cz = (Math.min(...zs) + Math.max(...zs)) / 2
  const scale = Math.min(
    208 / (Math.max(...xs) - Math.min(...xs)),
    88 / (Math.max(...zs) - Math.min(...zs)),
  )
  const project = ([x, , z]: Vec3) => [124 + (x - cx) * scale, 55 + (z - cz) * scale] as const
  const line = (list: Vec3[]) => list.map((p) => project(p).join(',')).join(' ')
  const [x, y] = project(path.pointAt(perimeter * seat.shift))
  const active = value.closed ? points : value.points
  const raw = Math.round(seat.shift * perimeter * 100)
  const change = (cm: number) => set({ shift: seat.shift + cm / (perimeter * 100) })
  const caption = value.closed ? t('整圈灯位', 'Loop lights') : t('沿边移动', 'Slide along')
  return (
    <div data-rim-controls="" className="space-y-2">
      <button
        className="block w-full cursor-crosshair rounded-lg border border-border bg-muted/50"
        type="button"
        title={t('点轮廓选一边', 'Pick an edge')}
        aria-label={t('从轮廓选边', 'Pick a rim segment')}
        onClick={(e) => {
          const svg = e.currentTarget.querySelector('svg')
          const matrix = svg?.getScreenCTM()
          if (!e.detail || !matrix)
            return select({ edge: (boundary.edge + 1) % surface.vertices.length, range: 'edge' })
          const q = new DOMPoint(e.clientX, e.clientY).matrixTransform(matrix.inverse())
          const hits = nearestSurfaceEdges(
            points.slice(1).map((p, i) => ({ i, points: [points[i]!, p] })),
            new Vector3((q.x - 124) / scale + cx, 0, (q.y - 55) / scale + cz),
            true,
          )
          select({
            range: 'edge',
            edge: (boundary.edge + hits[0]!.edge.i) % surface.vertices.length,
          })
        }}
      >
        <svg viewBox="0 0 248 110" className="block w-full" aria-hidden="true">
          <polyline
            points={line(points)}
            fill="currentColor"
            fillOpacity={0.04}
            stroke="currentColor"
            strokeOpacity={0.36}
            strokeWidth={1.5}
          />
          <polyline
            points={line(active)}
            fill="none"
            stroke="#12ae94"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={3.5}
          />
          {points.slice(0, -1).map((p) => {
            const [x, y] = project(p)
            return (
              <circle cx={x} cy={y} key={p.join(',')} r={1.65} fill="currentColor" opacity={0.6} />
            )
          })}
          <circle cx={x} cy={y} r={5.5} fill="#ffb744" stroke="#fff" strokeWidth={1.8} />
        </svg>
      </button>
      <div className="flex items-center gap-1">
        <span className="mr-auto text-xs">{caption}</span>
        <button
          className={chip}
          type="button"
          aria-label={t('后退一厘米', 'Back 1 cm')}
          onClick={() => change(-1)}
        >
          <Minus className="mx-auto size-3.5" />
        </button>
        <output className="min-w-14 text-center text-xs tabular-nums">
          {raw > 0 ? '+' : ''}
          {raw} cm
        </output>
        <button
          className={chip}
          type="button"
          aria-label={t('前进一厘米', 'Forward 1 cm')}
          onClick={() => change(1)}
        >
          <Plus className="mx-auto size-3.5" />
        </button>
        <button
          className={chip}
          type="button"
          aria-label={t('回到起点', 'Return to start')}
          onClick={() => set({ shift: 0 })}
        >
          <RotateCcw className="mx-auto size-3.5" />
        </button>
      </div>
      <input
        type="range"
        aria-label={caption}
        min={-50}
        max={50}
        step={0.01}
        value={seat.shift * 100}
        aria-valuetext={raw + ' cm'}
        onChange={(e) => set({ shift: Number(e.target.value) / 100 })}
        className="block h-3 w-full accent-emerald-500"
      />
      {inset}
    </div>
  )
}

'use client'
import { type AnyNodeId, useLiveNodeOverrides, useScene } from '@pascal-app/core'
import { swallowNextClick, useEditor } from '@pascal-app/editor'
import { Html } from '@react-three/drei'
import { useFrame, useThree } from '@react-three/fiber'
import { ArrowDownUp } from 'lucide-react'
import type { ReactNode } from 'react'
import { useEffect, useRef } from 'react'
import { type Group, Matrix4, Raycaster, Vector2, Vector3 } from 'three'
import { useShallow } from 'zustand/react/shallow'
import { updateLight } from './commands'
import { useText } from './controls'
import { layoutDependencies } from './drop-path'
import { makeLayout } from './layout'
import { linkedSag, sagAfterDrag } from './light-path'
import { lightVerticalDragPoint } from './placement'
import { columnPatch } from './quick-install'
import { shaftRange } from './quick-layout'
import type { LightSettings, StringLightNode, Vec3 } from './schema'
import { setDraft, useLightDraft } from './store'

export function DropHandle({ value, draft = false }: { value: StringLightNode; draft?: boolean }) {
  const view = useEditor((s) => s.viewMode)
  useScene(useShallow((s) => layoutDependencies(value, s.nodes)))
  const t = useText()
  if (view === '2d') return null
  const layout = makeLayout(value)
  const effective = layout.effectiveDropLength ?? value.dropLength
  const limited = effective + 0.005 < value.dropLength
  const base = layout.hem ?? value.points[0]!
  if (!layout.hem && !layout.skippedColumns) return null
  // The next lamp shares this endpoint unless a new column begins.
  // Swing weight stays unchanged when the lower lamps are obstructed.
  const ends =
    value.closed && layout.hem
      ? layout.bulbs
          .filter(
            (b, i, row) =>
              row[i + 1]?.mount !== b.position && Math.abs(b.position[1] - base[1]) < 0.01,
          )
          .map((b) => b.position)
      : undefined
  return (
    <VerticalHandle
      value={value}
      draft={draft}
      base={base}
      kind="hem"
      ends={ends}
      label={t('拖动调整垂长', 'Drag to resize drops')}
      patch={(dy) => ({
        dropLength: Math.max(0.04, Math.min(6, Math.round((effective - dy) * 100) / 100)),
      })}
    >
      {(limited ? layout.hemHeight! : value.dropLength).toFixed(2)} m
      {layout.shortenedColumns ? (
        <span className="text-muted-foreground">
          {t(
            '遇阻缩短 · ' + layout.shortenedColumns + ' 列',
            'Shortened · ' + layout.shortenedColumns + ' drops',
          )}
        </span>
      ) : layout.roofColumns ? (
        <span className="text-muted-foreground">
          {t('避开屋面 · ' + layout.roofColumns + ' 列', 'Roof · ' + layout.roofColumns + ' drops')}
        </span>
      ) : (
        limited && <span className="text-muted-foreground">{t('已达离地限制', 'Floor limit')}</span>
      )}
      {layout.skippedColumns > 0 && (
        <span className="text-muted-foreground">
          {layout.doorwayColumns === layout.skippedColumns
            ? t('门口留空', 'Doorway')
            : t('避让', 'Clear')}{' '}
          · {layout.skippedColumns} {t('列', 'drops')}
        </span>
      )}
    </VerticalHandle>
  )
}

export function WindingHandles({
  value,
  draft = false,
}: {
  value: StringLightNode
  draft?: boolean
}) {
  const t = useText()
  const host = useScene((s) => s.nodes[value.surfaceTargets[0] as AnyNodeId])
  const view = useEditor((s) => s.viewMode)
  const winding = value.winding
  if (view === '2d' || !winding || host?.type !== 'column') return null
  const { span } = shaftRange(host)
  return (
    <>
      {(['bottom', 'top'] as const).map((edge) => {
        const lower = edge === 'bottom'
        const label = lower ? t('下端', 'Base') : t('上端', 'Top')
        const base = lower ? value.points[0]! : value.points.at(-1)!
        return (
          <VerticalHandle
            key={edge}
            kind={edge}
            value={value}
            draft={draft}
            base={base}
            label={t('拖动调整', 'Drag to move ') + label}
            patch={(dy) => {
              const next = winding[edge] + dy / span
              const fraction = Math.min(
                lower ? winding.top - 0.05 : 1,
                Math.max(lower ? 0 : winding.bottom + 0.05, next),
              )
              return columnPatch(value, { [edge]: fraction })
            }}
          >
            {label} {base[1].toFixed(2)} m
          </VerticalHandle>
        )
      })}
    </>
  )
}

export function CanopyHandle({
  value,
  draft = false,
}: {
  value: StringLightNode
  draft?: boolean
}) {
  const t = useText()
  const view = useEditor((s) => s.viewMode)
  if (view === '2d' || !value.canopy) return null
  const { runs } = makeLayout(value)
  const index = Math.floor(runs.length / 2)
  const run = runs[index]
  if (!run?.length) return null
  return (
    <VerticalHandle
      kind="sag"
      draft={draft}
      value={value}
      base={run[Math.floor(run.length / 2)]!}
      label={t('拖动调整全部灯排下垂', 'Drag to adjust all rows')}
      patch={(dy) =>
        linkedSag(
          value,
          Math.max(0, Math.min(3, Math.round(sagAfterDrag(value, index, dy) * 100) / 100)),
        )
      }
    >
      {t('整组', 'All')} {value.sag.toFixed(2)} m
    </VerticalHandle>
  )
}

function VerticalHandle({
  value,
  draft,
  kind,
  label,
  ends,
  base,
  patch,
  children,
}: {
  value: StringLightNode
  draft: boolean
  kind: 'hem' | 'top' | 'bottom' | 'sag'
  label: string
  ends?: Vec3[]
  base: Vec3
  patch: (dy: number) => Partial<LightSettings>
  children: ReactNode
}) {
  const { camera, gl } = useThree()
  const group = useRef<Group>(null!)
  const release = useRef<(() => void) | null>(null)
  useEffect(() => () => release.current?.(), [])
  // On a loop the halfway station can be behind the roof. Keep a single
  // handle on a near visible drop, clear of the bottom toolbar.
  const eye = new Matrix4(),
    previous = new Matrix4(),
    projection = new Matrix4(),
    screen = new Vector3()
  useFrame(() => {
    const handle = group.current
    if (!ends?.length || !handle?.parent) return
    eye.multiplyMatrices(camera.matrixWorldInverse, handle.parent.matrixWorld)
    if (previous.equals(eye) && projection.equals(camera.projectionMatrix)) return
    projection.copy(camera.projectionMatrix)
    previous.copy(eye)
    let best = Infinity
    handle.position.fromArray(base)
    for (let i = 0; i < ends.length; i += Math.ceil(ends.length / 48)) {
      const end = ends[i]!
      screen.fromArray(end).applyMatrix4(eye)
      const depth = -screen.z
      screen.applyMatrix4(camera.projectionMatrix)
      if (depth <= 0 || Math.abs(screen.x) > 0.88 || Math.abs(screen.y) > 0.9) continue
      const score = depth + Math.abs(screen.x) * 1.6 + Math.max(0, -screen.y - 0.61) * 25
      if (score < best) {
        best = score
        handle.position.fromArray(end)
      }
    }
    handle.updateMatrixWorld()
  })
  return (
    <group ref={group} position={base}>
      <Html center zIndexRange={[38, 28]} style={{ pointerEvents: 'none' }}>
        {(kind === 'top' || kind === 'bottom') && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute left-1/2 top-1/2 z-10 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-emerald-400 shadow"
          >
            <span
              className={`absolute top-1/2 h-px w-10 bg-white shadow ${kind === 'bottom' ? 'right-full' : 'left-full'}`}
            />
          </span>
        )}
        <button
          type="button"
          data-scene-handle="1"
          data-light-hem={kind === 'hem' ? '' : undefined}
          data-light-winding={kind === 'top' || kind === 'bottom' ? kind : undefined}
          data-light-canopy={kind === 'sag' ? '' : undefined}
          aria-label={label}
          className={`pointer-events-auto relative ${kind === 'hem' || kind === 'sag' ? 'top-5' : kind === 'bottom' ? '-left-20' : 'left-20'} flex h-8 cursor-ns-resize touch-none items-center gap-1 whitespace-nowrap rounded-lg border border-border bg-background px-2 text-xs font-medium text-foreground shadow-md`}
          onClick={(e) => e.stopPropagation()}
          onPointerDown={(e) => {
            if (e.button !== 0 || release.current) return
            e.stopPropagation()
            e.preventDefault()
            swallowNextClick()
            const target = e.currentTarget
            target.setPointerCapture(e.pointerId)
            const anchor = group.current.getWorldPosition(new Vector3())
            const start = anchor.clone().project(camera)
            const direction = camera.getWorldDirection(new Vector3())
            const depth = Math.abs(anchor.clone().applyMatrix4(camera.matrixWorldInverse).z)
            const width = gl.domElement.clientWidth,
              height = gl.domElement.clientHeight
            const scale =
              (2 * ('isPerspectiveCamera' in camera ? depth : 1)) /
              (height * camera.projectionMatrix.elements[5]!)
            const caster = new Raycaster()
            const ray = (dx: number, dy: number) => {
              caster.setFromCamera(
                new Vector2(start.x + (2 * dx) / width, start.y - (2 * dy) / height),
                camera,
              )
              return caster.ray.clone()
            }
            const initial = ray(0, 0)
            const before = useLightDraft.getState()
            let pending: Partial<LightSettings> | null = null
            function move(event: PointerEvent) {
              if (event.pointerId !== e.pointerId) return
              const dy = event.clientY - e.clientY
              const next = lightVerticalDragPoint(
                anchor,
                initial,
                ray(event.clientX - e.clientX, dy),
                direction,
                -dy * scale,
              )
              try {
                pending = patch(next.y - anchor.y)
                if (draft) setDraft(pending)
                else useLiveNodeOverrides.getState().set(value.id, pending)
              } catch (err) {
                pending = null
                useLightDraft.setState({ error: err instanceof Error ? err.message : String(err) })
              }
            }
            function end(save: boolean) {
              window.removeEventListener('pointermove', move)
              window.removeEventListener('pointerup', up)
              window.removeEventListener('pointercancel', cancel)
              window.removeEventListener('keydown', key, true)
              window.removeEventListener('blur', cancel)
              if (target.hasPointerCapture(e.pointerId)) target.releasePointerCapture(e.pointerId)
              release.current = null
              if (draft) {
                if (!save && useLightDraft.getState().quick)
                  useLightDraft.setState({
                    settings: before.settings,
                    points: before.points,
                    anchors: before.anchors,
                  })
                return
              }
              try {
                if (save && pending) updateLight(value.id, pending)
                useLightDraft.setState({ error: '' })
              } catch (err) {
                useLightDraft.setState({ error: err instanceof Error ? err.message : String(err) })
              } finally {
                useLiveNodeOverrides.getState().clear(value.id)
              }
            }
            function key(event: KeyboardEvent) {
              if (event.key === 'Escape') {
                event.preventDefault()
                event.stopImmediatePropagation()
                end(false)
              }
            }
            function up(event: PointerEvent) {
              if (event.pointerId === e.pointerId) end(true)
            }
            function cancel() {
              end(false)
            }
            release.current = cancel
            window.addEventListener('pointermove', move)
            window.addEventListener('pointerup', up)
            window.addEventListener('pointercancel', cancel)
            window.addEventListener('keydown', key, true)
            window.addEventListener('blur', cancel)
          }}
        >
          <ArrowDownUp size={14} />
          {children}
        </button>
      </Html>
    </group>
  )
}

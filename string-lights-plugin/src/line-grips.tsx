'use client'
import { Html } from '@react-three/drei'
import { useThree } from '@react-three/fiber'
import { useEffect, useRef } from 'react'
import { useLiveNodeOverrides } from '@pascal-app/core'
import { updateLight } from './commands'
import { type Matrix4, Plane, Raycaster, Vector2, Vector3 } from 'three'
import { useText } from './controls'
import {
  type LineForm,
  lineRange,
  moveKnot,
  profileKnots,
  straightForm,
  trimLine,
} from './line-form'
import type { LightSettings } from './schema'
import { checkpoint, editLine, type LineKey } from './placed-edit'
import { setDraft, useLightDraft } from './store'

export function LineGrips({
  value,
  matrix,
  editKey,
  savedId,
}: {
  value: LightSettings
  matrix: Matrix4
  editKey?: LineKey
  savedId?: string
}) {
  const { camera, gl } = useThree()
  const t = useText()
  const active = useRef<{
    id: number
    form: LineForm
    point: Vector3
    index: number
    next?: LineForm
    before?: ReturnType<typeof checkpoint>
  } | null>(null)
  useEffect(
    () => () => {
      if (savedId && active.current?.next)
        useLiveNodeOverrides.getState().clearFields(savedId, ['lineForm'])
    },
    [savedId],
  )
  function save(form: LineForm) {
    if (!savedId) return
    try {
      updateLight(savedId, { lineForm: form })
    } catch (error) {
      useLightDraft.setState({ error: String(error) })
    } finally {
      useLiveNodeOverrides.getState().clearFields(savedId, ['lineForm'])
    }
  }
  const a = new Vector3(...value.points[0]!).applyMatrix4(matrix)
  const b = new Vector3(...value.points[1]!).applyMatrix4(matrix)
  const up = new Vector3(0, 1, 0).transformDirection(matrix)
  const dir = b.clone().sub(a)
  const rise = dir.dot(up)
  const width = dir.addScaledVector(up, -rise).length()
  if (width < 0.01) return null
  dir.normalize()
  const plane = new Plane().setFromNormalAndCoplanarPoint(dir.clone().cross(up), a)
  const project = (e: { clientX: number; clientY: number }) => {
    const box = gl.domElement.getBoundingClientRect()
    const mouse = new Vector2(
      ((e.clientX - box.left) * 2) / box.width - 1,
      1 - ((e.clientY - box.top) * 2) / box.height,
    )
    const cast = new Raycaster()
    cast.setFromCamera(mouse, camera)
    return cast.ray.intersectPlane(plane, new Vector3())
  }
  const current = value.lineForm ?? straightForm
  const { from, to, sites } = lineRange(value, current)
  const points = profileKnots(current, sites)
  const move = (form: LineForm, index: number, dx: number, dy: number) => {
    const range = lineRange(value, form)
    const knots = profileKnots(form, range.sites)
    const k = knots[index]!
    const delta = dx / width
    const next =
      index === 0
        ? trimLine(form, value, 'from', range.from + delta)
        : index === knots.length - 1
          ? trimLine(form, value, 'to', range.to + delta)
          : moveKnot(
              form,
              range.sites,
              index,
              k.t + delta / (range.to - range.from),
              k.y + dy - rise * delta,
            )
    if (editKey !== undefined) editLine(editKey, { lineForm: next }, active.current?.before)
    else if (savedId) {
      if (active.current) {
        active.current.next = next
        useLiveNodeOverrides.getState().set(savedId, { lineForm: next })
      } else save(next)
    } else setDraft({ lineForm: next })
  }
  return (
    <>
      {points.map((k, i) => {
        const label =
          i === 0 ? t('起点', 'Start') : i === points.length - 1 ? t('终点', 'End') : null
        if (label && (savedId || editKey !== undefined)) return null
        const position = a
          .clone()
          .lerp(b, from + k.t * (to - from))
          .addScaledVector(up, k.y)
        if (savedId) position.applyMatrix4(matrix.clone().invert())
        return (
          <Html key={label ?? i} center position={position} zIndexRange={[35, 34]}>
            <button
              type="button"
              data-line-grip={i}
              aria-label={label ?? t('移动挂点 ', 'Move point ') + i}
              className={
                'whitespace-nowrap rounded-full border-2 border-white/90 text-xs font-medium text-white shadow-md cursor-grab touch-none active:cursor-grabbing ' +
                (label
                  ? 'h-6 px-2 ' + (i ? 'bg-violet-600' : 'bg-emerald-700')
                  : 'h-4 w-4 bg-violet-500 hover:bg-violet-700')
              }
              onPointerDown={(e) => {
                if (e.button !== 0) return
                e.preventDefault()
                e.stopPropagation()
                const point = project(e)
                if (!point) return
                active.current = {
                  id: e.pointerId,
                  form: current,
                  point,
                  index: i,
                  before: editKey !== undefined ? checkpoint(editKey) : undefined,
                }
                e.currentTarget.setPointerCapture(e.pointerId)
              }}
              onPointerMove={(e) => {
                const drag = active.current
                if (!drag || drag.id !== e.pointerId) return
                e.stopPropagation()
                const delta = project(e)?.sub(drag.point)
                if (delta) move(drag.form, drag.index, delta.dot(dir), delta.dot(up))
              }}
              onLostPointerCapture={() => {
                if (savedId && active.current?.next)
                  useLiveNodeOverrides.getState().clearFields(savedId, ['lineForm'])
                active.current = null
              }}
              onPointerUp={(e) => {
                e.stopPropagation()
                if (active.current?.next) save(active.current.next)
                active.current = null
              }}
              onClick={(e) => e.stopPropagation()}
              onKeyDown={(e) => {
                if (!e.key.startsWith('Arrow')) return
                e.preventDefault()
                e.stopPropagation()
                const x = sites.length ? (width * (to - from)) / (sites.length - 1) : 0.01
                move(
                  current,
                  i,
                  e.key === 'ArrowLeft' ? -x : e.key === 'ArrowRight' ? x : 0,
                  e.key === 'ArrowUp' ? 0.01 : e.key === 'ArrowDown' ? -0.01 : 0,
                )
              }}
            >
              {label}
            </button>
          </Html>
        )
      })}
    </>
  )
}

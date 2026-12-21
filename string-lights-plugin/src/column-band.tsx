'use client'
import { type AnyNodeId, sceneRegistry, useScene } from '@pascal-app/core'
import { useEditor } from '@pascal-app/editor'
import { Html } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import { type Ref, useEffect, useImperativeHandle, useRef } from 'react'
import { Vector3 } from 'three'
import { useText } from './controls'
import { columnPatch } from './quick-install'
import { shaftRange } from './quick-layout'
import { setDraft, useLightDraft } from './store'

// In a perspective view the endpoints can have different camera depths.
// Horizontal movement never participates in the height calculation.
export function shaftFraction(
  y: number,
  top: number,
  bottom: number,
  topDepth: number,
  bottomDepth: number,
) {
  const u = Math.min(1, Math.max(0, (bottom - y) / (bottom - top)))
  return (u * bottomDepth) / ((1 - u) * topDepth + u * bottomDepth)
}
export function windingInterval(a: number, b: number) {
  if (Math.abs(a - b) < 0.05) return
  return { bottom: Math.min(a, b), top: Math.max(a, b) }
}

export type BandDrag = (event: PointerEvent, controls?: { enabled: boolean } | null) => void
export function ColumnBand({ id, drag }: { id: string; drag: Ref<BandDrag> }) {
  const t = useText()
  const host = useScene((s) => s.nodes[id as AnyNodeId])
  const plan = useEditor((s) => s.viewMode === '2d')
  const pad = useRef<HTMLDivElement>(null)
  const axis = useRef({ top: 0, bottom: 0, t: 1, b: 1 })
  const cancel = useRef<(() => void) | null>(null)
  useEffect(() => () => cancel.current?.(), [])
  useImperativeHandle(
    drag,
    () => (event, controls) => {
      if (event.button !== 0 || cancel.current) return
      event.preventDefault()

      const box = pad.current?.getBoundingClientRect()
      if (
        !box ||
        event.clientX < box.left ||
        event.clientX > box.right ||
        event.clientY < box.top ||
        event.clientY > box.bottom
      )
        return
      const enabled = controls?.enabled
      if (controls) controls.enabled = false
      const before = useLightDraft.getState(),
        el = event.target as HTMLCanvasElement,
        pointer = event.pointerId
      const { top, bottom, t, b } = axis.current
      const start = shaftFraction(event.clientY, top, bottom, t, b)
      el.setPointerCapture(pointer)
      let changed = false
      function move(e: PointerEvent) {
        if (e.pointerId !== pointer || useLightDraft.getState().automatic !== id) return
        const range = windingInterval(start, shaftFraction(e.clientY, top, bottom, t, b))
        if (!range) {
          if (changed)
            setDraft({
              points: before.points,
              anchors: before.anchors,
              winding: before.settings.winding,
            })
          changed = false
          return
        }
        try {
          setDraft(columnPatch(before.settings, range))
          changed = true
        } catch (error) {
          useLightDraft.setState({
            error: error instanceof Error ? error.message : String(error),
          })
        }
      }
      function finish(save: boolean) {
        window.removeEventListener('pointermove', move, true)
        window.removeEventListener('pointerup', up, true)
        window.removeEventListener('pointercancel', abort, true)
        window.removeEventListener('blur', abort)
        window.removeEventListener('keydown', key, true)
        if (el.hasPointerCapture(pointer)) el.releasePointerCapture(pointer)
        if (!save && changed && useLightDraft.getState().automatic === id)
          useLightDraft.setState({
            settings: before.settings,
            anchors: before.anchors,
            points: before.points,
          })
        if (controls) controls.enabled = enabled ?? true
        cancel.current = null
      }
      function up(e: PointerEvent) {
        if (e.pointerId === pointer) {
          move(e)
          finish(true)
        }
      }
      function abort() {
        finish(false)
      }
      function key(e: KeyboardEvent) {
        if (e.key === 'Escape') {
          e.preventDefault()
          e.stopImmediatePropagation()
          abort()
        }
      }
      cancel.current = abort
      window.addEventListener('pointermove', move, true)
      window.addEventListener('pointerup', up, true)
      window.addEventListener('pointercancel', abort, true)
      window.addEventListener('blur', abort)
      window.addEventListener('keydown', key, true)
    },
    [id],
  )
  useFrame(({ camera, size, gl }) => {
    const node = sceneRegistry.nodes.get(id)
    const area = pad.current
    if (host?.type !== 'column' || !node || !area) return
    const { bottom, span } = shaftRange(host)
    const project = (height: number) => {
      const v = node.localToWorld(new Vector3(0, height, 0))
      const depth =
        'isPerspectiveCamera' in camera ? -v.clone().applyMatrix4(camera.matrixWorldInverse).z : 1
      v.project(camera)
      return { x: ((v.x + 1) * size.width) / 2, y: ((1 - v.y) * size.height) / 2, depth }
    }
    const a = project(bottom),
      b = project(bottom + span)
    const visible = a.depth > 0 && b.depth > 0 && a.y - b.y > 20 && b.depth > 0 && a.depth > 0
    area.style.display = visible ? 'block' : 'none'
    if (!visible) return
    const top = gl.domElement.getBoundingClientRect().top
    axis.current = { top: top + b.y, bottom: top + a.y, t: b.depth, b: a.depth }
    area.style.transform = 'translate(' + ((a.x + b.x) / 2 - 40) + 'px,' + b.y + 'px)'
    area.style.height = a.y - b.y + 'px'
  })
  if (plan || host?.type !== 'column') return null
  return (
    <Html calculatePosition={() => [0, 0]} zIndexRange={[26, 23]} style={{ pointerEvents: 'none' }}>
      <div
        ref={pad}
        data-winding-axis=""
        aria-hidden="true"
        style={{
          position: 'absolute',
          left: 0,
          top: 0,
          width: 80,
          cursor: 'ns-resize',
          pointerEvents: 'none',
          touchAction: 'none',
        }}
      >
        <div
          style={{
            marginLeft: 39,
            height: '100%',
            borderLeft: '2px dashed #3bf3ba',
            filter: 'drop-shadow(0 0 2px #062f23)',
          }}
        />
        <div
          style={{
            position: 'absolute',
            left: 90,
            top: '46%',
            padding: '6px 11px',
            background: '#172120ed',
            color: '#fff',
            whiteSpace: 'nowrap',
            borderRadius: 9,
            fontSize: 13,
            pointerEvents: 'none',
          }}
        >
          {t('↕ 拖出缠绕范围', '↕ Drag to set range')}
        </div>
      </div>
    </Html>
  )
}

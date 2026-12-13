'use client'

import { emitter, sceneRegistry } from '@pascal-app/core'
import type { BuildingNode, LevelNode } from '@pascal-app/core/schema'
import { useEditor, useViewer } from '@pascal-app/editor'
import { useFrame, useThree } from '@react-three/fiber'
import type CameraControls from 'camera-controls'
import { createContext, type ReactNode, useContext, useEffect, useRef, useState } from 'react'
import { type PerspectiveCamera, Vector3 } from 'three'
import { type Room, stepInside } from '@/lib/backlot/rooms'

type Visit = { room: Room }
type Controls = {
  snap: number
  visit: Visit | null
  look: (v: Visit | null) => void
  save: () => void
}
const Navigation = createContext<Controls | null>(null)
export function useVisit() {
  return useContext(Navigation)!
}
function selectLevel(node: LevelNode) {
  useViewer.getState().setSelection({
    buildingId: node.parentId as BuildingNode['id'],
    levelId: node.id,
    selectedIds: [],
  })
}
function setup() {
  const e = useEditor.getState(),
    v = useViewer.getState()
  e.setMode('select')
  e.setViewMode('3d')
  v.setCameraMode('perspective')
  v.setLevelMode('stacked')
  v.setWallMode('up')
}

export function VisitProvider({ children }: { children: ReactNode }) {
  const [visit, look] = useState<Visit | null>(null)
  const [snap, save] = useState(0)
  const panel = useEditor((s) => s.activeSidebarPanel)
  const mode = useEditor((s) => s.mode)
  const view = useEditor((s) => s.viewMode)
  useEffect(() => {
    if (visit && (panel !== 'items' || mode !== 'select' || view !== '3d')) look(null)
  }, [panel, mode, view, visit])
  return (
    <Navigation.Provider
      value={{
        snap,
        visit,
        look: (v) => {
          if (v) {
            setup()
            selectLevel(v.room.level)
          }
          look(v)
        },
        save: () => save((i) => i + 1),
      }}
    >
      {children}
    </Navigation.Provider>
  )
}
function download(canvas: HTMLCanvasElement) {
  const copy = document.createElement('canvas')
  copy.width = canvas.width
  copy.height = canvas.height
  copy.getContext('2d')?.drawImage(canvas, 0, 0)
  copy.toBlob((blob) => {
    if (!blob) return
    const a = document.createElement('a')
    a.download = '预览-' + Date.now() + '.png'
    a.href = URL.createObjectURL(blob)
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 10000)
  })
}

// Lives inside the editor's existing R3F canvas. No second renderer, stored
// camera objects or extra render loop. The normal editor owns exterior orbit.
export function RoomLens() {
  const { visit, look, snap } = useVisit()
  const { camera, gl, invalidate } = useThree()
  const controls = useThree((s) => s.controls) as unknown as CameraControls | null
  const prevSnap = useRef(snap)
  const advance = useRef<((dt: number) => void) | null>(null)
  useEffect(() => {
    if (snap !== prevSnap.current) invalidate()
  }, [snap, invalidate])
  useFrame((_, dt) => {
    if (snap !== prevSnap.current) {
      prevSnap.current = snap
      queueMicrotask(() => download(gl.domElement))
    }
    advance.current?.(dt)
  })
  const exit = useRef(look)
  exit.current = look
  useEffect(() => {
    if (!visit || !controls || !(camera as PerspectiveCamera).isPerspectiveCamera) return
    const cam = camera as PerspectiveCamera,
      canvas = gl.domElement,
      room = visit.room
    emitter.emit('camera-controls:cancel-pose')
    const original = {
      eye: controls.getPosition(new Vector3(), false),
      aim: controls.getTarget(new Vector3(), false),
      enabled: controls.enabled,
      fov: cam.fov,
      near: cam.near,
      zoom: cam.zoom,
    }
    const range = useViewer.getState().depthRange
    useViewer.getState().setDepthRange({ near: 0.08, far: 10 })
    controls.enabled = false
    cam.near = 0.035
    cam.zoom = 1
    let pos = room.start,
      yaw = Math.atan2(room.aim[0] - pos[0], pos[1] - room.aim[1]),
      pitch = -0.1,
      fov = 64
    let drag: { id: number; x: number; y: number } | undefined
    const keys = new Set<string>()
    const draw = () => {
      const root = sceneRegistry.nodes.get(room.level.id)
      const eye = new Vector3(pos[0], room.floor + 1.56, pos[1])
      const aim = eye
        .clone()
        .add(
          new Vector3(
            Math.sin(yaw) * Math.cos(pitch),
            Math.sin(pitch),
            -Math.cos(yaw) * Math.cos(pitch),
          ).multiplyScalar(2),
        )
      root?.localToWorld(eye)
      root?.localToWorld(aim)
      controls.setLookAt(eye.x, eye.y, eye.z, aim.x, aim.y, aim.z, false)
      controls.update(0)
      cam.fov = fov
      cam.updateProjectionMatrix()
      invalidate()
    }
    draw()
    const move = (dt: number) => {
      const left = Number(keys.has('KeyA')) - Number(keys.has('KeyD'))
      const forward = Number(keys.has('KeyW')) - Number(keys.has('KeyS'))
      if (!left && !forward) return
      const step = (Math.min(dt, 0.09) * 1.32) / Math.hypot(left, forward)
      pos = stepInside(
        room,
        pos,
        (forward * Math.sin(yaw) - left * Math.cos(yaw)) * step,
        (-forward * Math.cos(yaw) - left * Math.sin(yaw)) * step,
      )
      draw()
    }
    advance.current = move
    const pointer = (e: PointerEvent) => {
      e.stopImmediatePropagation()
      if (e.type === 'pointerdown') {
        drag = { id: e.pointerId, x: e.clientX, y: e.clientY }
        canvas.setPointerCapture(e.pointerId)
      } else if (drag?.id === e.pointerId) {
        if (e.type !== 'pointermove') {
          drag = undefined
          return
        }
        const gain = (fov * Math.PI) / (180 * Math.max(240, canvas.clientHeight))
        yaw -= (e.clientX - drag.x) * gain
        pitch = Math.max(-1.49, Math.min(1.49, pitch + (e.clientY - drag.y) * gain))
        drag.x = e.clientX
        drag.y = e.clientY
        draw()
      }
    }
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      e.stopImmediatePropagation()
      fov = Math.max(25, Math.min(90, fov * Math.exp(e.deltaY * 0.001)))
      draw()
    }
    const key = (e: KeyboardEvent) => {
      if (e.type === 'keyup') {
        keys.delete(e.code)
        return
      }
      if (
        (e.target as HTMLElement)?.closest?.('input,select,textarea,[contenteditable=true]') ||
        e.ctrlKey ||
        e.metaKey ||
        e.altKey
      )
        return
      if (e.code === 'Escape') {
        exit.current(null)
        return
      }
      if (!['KeyW', 'KeyA', 'KeyS', 'KeyD'].includes(e.code)) return
      e.preventDefault()
      e.stopImmediatePropagation()
      keys.add(e.code)
      invalidate()
    }
    const blur = () => {
      keys.clear()
      drag = undefined
    }
    const pointerTypes = ['pointerdown', 'pointermove', 'pointerup', 'pointercancel'] as const
    for (const name of pointerTypes) canvas.addEventListener(name, pointer, true)
    canvas.addEventListener('wheel', wheel, { capture: true, passive: false })
    window.addEventListener('keydown', key, true)
    window.addEventListener('keyup', key, true)
    window.addEventListener('blur', blur)
    return () => {
      advance.current = null
      for (const name of pointerTypes) canvas.removeEventListener(name, pointer, true)
      canvas.removeEventListener('wheel', wheel, true)
      window.removeEventListener('keydown', key, true)
      window.removeEventListener('keyup', key, true)
      window.removeEventListener('blur', blur)
      controls.enabled = original.enabled
      cam.near = original.near
      cam.zoom = original.zoom
      cam.fov = original.fov
      cam.updateProjectionMatrix()
      controls.setLookAt(...original.eye.toArray(), ...original.aim.toArray(), false)
      controls.update(0)
      useViewer.getState().setDepthRange(range)
      invalidate()
    }
  }, [camera, controls, gl, visit, invalidate])
  return null
}

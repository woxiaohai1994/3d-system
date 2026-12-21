'use client'
import { type AnyNodeId, sceneRegistry, useScene } from '@pascal-app/core'
import { Html } from '@react-three/drei'
import { useThree } from '@react-three/fiber'
import { useRef } from 'react'
import { Vector2, Vector3 } from 'three'
import { useText } from './controls'
import { fullFrame } from './frame-guide'
import { frameTrack, moveFrameEnd } from './frame-section'
import { previewHost } from './quick-install'
import { useLightDraft } from './store'
import type { LightSettings } from './schema'
import { GuideStroke } from './mount-feedback'

export function FrameEndpoints({
  id,
  value,
  levelId,
}: {
  id: string
  value: LightSettings
  levelId: string
}) {
  const nodes = useScene((s) => s.nodes)
  const host = nodes[id as AnyNodeId]
  const { camera, gl } = useThree()
  const active = useRef<number | null>(null)
  const t = useText()
  const level = sceneRegistry.nodes.get(levelId)
  const range = value.frameRange
  if (!level || (host?.type !== 'window' && host?.type !== 'door') || typeof range !== 'object')
    return null
  const full = fullFrame(nodes, host, value).path
  const track = frameTrack(full)
  const world = (p: number[]) => new Vector3(...p).applyMatrix4(level.matrixWorld)
  const line = track.spans.flatMap((span, i) =>
    span.samples.slice(i ? 1 : 0).map((p) => world(p).toArray()),
  )
  const change = (key: 'start' | 'end', v: number) => {
    const next = moveFrameEnd(range, key, v, full.closed)
    if (next === range) return
    try {
      previewHost(id, next)
    } catch (error) {
      useLightDraft.setState({ error: error instanceof Error ? error.message : String(error) })
    }
  }
  const move = (key: 'start' | 'end', clientX: number, clientY: number) => {
    const rect = gl.domElement.getBoundingClientRect()
    const mouse = new Vector2(clientX - rect.left, clientY - rect.top)
    const project = (p: number[]) => {
      const v = world(p).project(camera)
      return new Vector2(((v.x + 1) * rect.width) / 2, ((1 - v.y) * rect.height) / 2)
    }
    let best = Infinity,
      position = 0
    for (const span of track.spans) {
      let a = project(span.samples[0]!)
      for (let i = 1; i < span.samples.length; i++) {
        const b = project(span.samples[i]!)
        const delta = b.clone().sub(a)
        const u = Math.max(
          0,
          Math.min(1, mouse.clone().sub(a).dot(delta) / Math.max(delta.lengthSq(), 1e-8)),
        )
        const distance = a.lerp(b, u).distanceToSquared(mouse)
        if (distance < best) {
          best = distance
          const lo = span.lengths[i - 1]!,
            hi = span.lengths[i]!
          position = span.start + lo + (hi - lo) * u
        }
        a = b
      }
    }
    change(key, position / track.total)
  }
  return (
    <>
      <GuideStroke outline subtle lines={[line]} point={line[0]!} />
      {(['start', 'end'] as const).map((key) => {
        const first = key === 'start'
        const label = first ? t('起点', 'Start') : t('终点', 'End')
        return (
          <Html
            key={key}
            center
            position={world(first ? value.points[0]! : value.points.at(-1)!)}
            zIndexRange={[35, 34]}
          >
            <button
              type="button"
              data-frame-end={key}
              aria-label={t('沿框拖动', 'Drag along frame ') + label}
              className={
                'h-6 whitespace-nowrap rounded-full border border-white/80 px-2 text-xs font-medium text-white shadow-md cursor-grab touch-none active:cursor-grabbing ' +
                (first ? 'bg-emerald-700' : 'bg-violet-600')
              }
              onPointerDown={(e) => {
                if (e.button !== 0) return
                e.preventDefault()
                e.stopPropagation()
                active.current = e.pointerId
                e.currentTarget.setPointerCapture(e.pointerId)
              }}
              onPointerMove={(e) => {
                if (active.current === e.pointerId) {
                  e.stopPropagation()
                  move(key, e.clientX, e.clientY)
                }
              }}
              onLostPointerCapture={() => {
                active.current = null
              }}
              onPointerUp={(e) => {
                e.stopPropagation()
                active.current = null
              }}
              onClick={(e) => e.stopPropagation()}
              onKeyDown={(e) => {
                if (!e.key.startsWith('Arrow')) return
                e.preventDefault()
                e.stopPropagation()
                change(
                  key,
                  range[key] +
                    ((['ArrowRight', 'ArrowDown'].includes(e.key) ? 1 : -1) * 0.01) / track.total,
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

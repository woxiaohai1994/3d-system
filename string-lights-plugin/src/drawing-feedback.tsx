'use client'
import { type AnyNodeId, useScene } from '@pascal-app/core'
import { useEditor } from '@pascal-app/editor'
import { Html } from '@react-three/drei'
import { X } from 'lucide-react'
import { Matrix4, Vector3 } from 'three'
import { useText } from './controls'
import { GuideStroke } from './mount-feedback'
import type { Vec3 } from './schema'
import { useLightDraft } from './store'

export function DrawingFeedback({
  points,
  frame = new Matrix4(),
  feedback,
  lines,
  invalid,
}: {
  lines?: Vec3[][]
  invalid?: boolean
  points: Vec3[]
  frame?: Matrix4
  feedback: ReturnType<typeof useLightDraft.getState>['feedback']
}) {
  const view = useEditor((s) => s.viewMode)
  const target = useScene((s) =>
    feedback?.targetId ? s.nodes[feedback.targetId as AnyNodeId] : null,
  )
  const t = useText()
  const offer = useLightDraft((s) => s.frameOffer)
  if (view === '2d' || typeof document === 'undefined') return null
  return (
    <>
      {lines && lines[0]?.[0] && (
        <GuideStroke point={feedback?.point ?? lines[0][0]} lines={lines} invalid={invalid} />
      )}
      {Array.from(points.entries(), ([index, point]) =>
        points.length > 10 && index !== 0 && index !== points.length - 1 ? null : (
          <Html
            key={index}
            position={new Vector3(...point).applyMatrix4(frame)}
            center
            zIndexRange={[30, 20]}
            style={{ pointerEvents: 'none' }}
          >
            <div
              data-light-draft-point={index + 1}
              className="flex h-6 w-6 items-center justify-center rounded-full border-2 border-background bg-primary text-xs font-semibold text-primary-foreground shadow-sm"
            >
              {index + 1}
            </div>
          </Html>
        ),
      )}
      {offer && (
        <>
          <Html
            center
            position={offer.glass}
            zIndexRange={[30, 20]}
            style={{ pointerEvents: 'none' }}
          >
            <X size={20} className="rounded-full bg-red-700 p-0.5 text-white" aria-hidden="true" />
          </Html>
          <Html
            center
            position={offer.point}
            zIndexRange={[41, 31]}
            style={{ pointerEvents: 'none' }}
          >
            <div className="h-3 w-3 rounded-full border-2 border-white bg-emerald-600 shadow" />
            <button
              type="button"
              data-scene-handle="1"
              className="pointer-events-auto absolute left-1/2 top-5 h-8 w-max -translate-x-1/2 rounded-lg bg-emerald-800 px-3 text-xs font-medium text-white shadow-md hover:bg-emerald-900 focus-visible:ring-2 focus-visible:ring-ring"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation()
                offer.accept()
              }}
            >
              {offer.door ? t('改挂门框', 'Use door frame') : t('改挂窗框', 'Use window frame')}
            </button>
          </Html>
        </>
      )}
      {feedback && !offer && (
        <Html position={feedback.point} zIndexRange={[30, 20]} style={{ pointerEvents: 'none' }}>
          <div className="relative">
            <div className="absolute -left-1.5 -top-1.5 h-3 w-3 rounded-full border-2 border-emerald-700 bg-white shadow-sm" />
            <div
              data-testid="light-placement-feedback"
              className="ml-4 mt-3 w-max max-w-56 rounded-md border border-border bg-background px-2 py-1 text-xs text-foreground shadow-sm"
            >
              {feedback.edge
                ? t('轮廓', 'Outline')
                : target
                  ? target.name || t('物体表面', 'Object surface')
                  : t('悬空挂点', 'Free support')}{' '}
              · {feedback.height.toFixed(2)} m
              <div className="font-medium">
                {points.length
                  ? t('单击放下一点', 'Click to add')
                  : t('单击放起点', 'Click to start')}
              </div>
            </div>
          </div>
        </Html>
      )}
    </>
  )
}

'use client'
import { type AnyNodeId, type CameraPose, useScene } from '@pascal-app/core'
import type { SceneCameraNode } from '@pascal-app/core/schema'
import { subscribeCameraPose, useInteractionScope } from '@pascal-app/editor'
import { useViewer } from '@pascal-app/viewer'
import { Camera, Undo2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Euler, Vector3 } from 'three'
import { useText } from './controls'
import { applyLightView } from './install-view'
import { editInstalledLight } from './installed-lights'
import { installedLights } from './installed'

export function LightCameraViews({ onView }: { onView: () => void }) {
  const t = useText()
  const nodes = useScene((s) => s.nodes)
  const selected = useViewer((s) => s.selection.selectedIds)
  const busy = useInteractionScope((s) => s.scope.kind !== 'idle')
  const cameras = useMemo(
    () =>
      Object.values(nodes).filter(
        (n): n is SceneCameraNode =>
          n.type === 'scene-camera' &&
          n.metadata.lightPreview === true &&
          !n.rig &&
          !!n.parentId &&
          nodes[n.parentId as AnyNodeId]?.type === 'site',
      ),
    [nodes],
  )
  const [original, save] = useState<CameraPose>()
  if (!cameras.length) return null
  return (
    <div
      className="flex flex-wrap items-center gap-1.5 text-xs"
      aria-label={t('查看灯串', 'Light views')}
      role="group"
    >
      <Camera className="size-3.5 text-muted-foreground" />
      {cameras.map((camera) => (
        <button
          key={camera.id}
          type="button"
          disabled={busy}
          aria-pressed={selected.length === 1 && selected[0] === camera.metadata.lightTargetId}
          title={
            camera.metadata.lightTargetId
              ? t('查看并编辑这串灯', 'View and edit this string')
              : t('查看全景', 'Overview')
          }
          className="min-w-0 truncate rounded-lg bg-secondary px-2 py-1.5 hover:bg-accent aria-pressed:bg-violet-500/20 aria-pressed:ring-1 aria-pressed:ring-violet-400"
          onClick={() => {
            if (!original) {
              const unsubscribe = subscribeCameraPose(save)
              unsubscribe()
            }
            const light = installedLights(nodes).all.find(
              (row) => row.id === camera.metadata.lightTargetId,
            )
            if (light) editInstalledLight(light.id)
            else useViewer.getState().setSelection({ selectedIds: [] })
            onView()
            const target = new Vector3(0, 0, -camera.orbitDistance)
              .applyEuler(new Euler(...camera.rotation))
              .add(new Vector3(...camera.position))
            applyLightView({
              position: camera.position,
              target: target.toArray(),
              projection: camera.projection,
              viewWidth: (camera.orthographicHeight * 16) / 9,
            })
          }}
        >
          {camera.name}
        </button>
      ))}
      {original && (
        <button
          type="button"
          disabled={busy}
          className="p-1"
          aria-label={t('还原视角', 'Restore view')}
          title={t('还原视角', 'Restore view')}
          onClick={() => {
            applyLightView(original)
            save(undefined)
          }}
        >
          <Undo2 className="size-3.5" />
        </button>
      )}
    </div>
  )
}

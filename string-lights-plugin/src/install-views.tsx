'use client'
import { type CameraPose, emitter } from '@pascal-app/core'
import { useViewer } from '@pascal-app/viewer'
import { Camera } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Matrix4, Quaternion, Vector3 } from 'three'
import { useText } from './controls'
import { switchInstallView, useInstallViews } from './install-view'

function Preview({ pose }: { pose: CameraPose }) {
  const [url, show] = useState('')
  useEffect(() => {
    let active = true,
      objectUrl = ''
    const handle = requestAnimationFrame(() => {
      const eye = new Vector3(...pose.position),
        target = new Vector3(...pose.target)
      const quaternion = new Quaternion().setFromRotationMatrix(
        new Matrix4().lookAt(eye, target, new Vector3(0, 1, 0)),
      )
      const fov =
        (2 * Math.atan((pose.viewWidth ?? 1) / (2 * eye.distanceTo(target) * 1.5)) * 180) / Math.PI
      emitter.emit('camera-controls:generate-thumbnail', {
        projectId: useViewer.getState().projectId ?? '',
        requestId: 'light-view-' + crypto.getRandomValues(new Uint32Array(2)).join('-'),
        captureMode: 'standard',
        standardSize: { w: 240, h: 160 },
        cameraPose: { position: pose.position, quaternion: quaternion.toArray(), fov },
        preview(blob) {
          if (!active) return
          objectUrl = URL.createObjectURL(blob)
          show(objectUrl)
        },
      })
    })
    return () => {
      active = false
      cancelAnimationFrame(handle)
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [pose])
  return url ? (
    <img src={url} alt="" className="aspect-[3/2] w-full object-cover" />
  ) : (
    <span className="flex aspect-[3/2] w-full items-center justify-center text-muted-foreground">
      <Camera size={16} />
    </span>
  )
}
export function InstallViews() {
  const { choices, open } = useInstallViews()
  const t = useText()
  const labels = {
    front: t('正视', 'Front'),
    top: t('鸟瞰', 'Top'),
    high: t('高位斜视', 'High angle'),
    roofs: t('对照屋面', 'Compare roofs'),
    side: t('侧视', 'Side'),
    perspective: t('右前方', 'Right'),
    reverse: t('左前方', 'Left'),
  }
  if (!open || !choices.length) return null
  return (
    <div className="grid grid-cols-3 gap-1" data-install-views>
      {choices.map(({ mode, pose, visible, separated }) => (
        <button
          type="button"
          className="overflow-hidden rounded-lg border bg-secondary text-xs hover:border-violet-500"
          key={mode}
          onClick={() => switchInstallView(mode, pose)}
        >
          <Preview pose={pose} />
          <span className="block truncate px-1 py-1">
            {labels[mode]}
            {visible < 0.65
              ? t(' · 遮挡', ' · Hidden')
              : separated < 0.65
                ? t(' · 重叠', ' · Overlap')
                : ''}
          </span>
        </button>
      ))}
    </div>
  )
}

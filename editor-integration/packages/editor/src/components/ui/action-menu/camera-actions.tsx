'use client'

import {emitter} from '@pascal-app/core'
import { useI18n } from '../../../i18n'
import useEditor from '../../../store/use-editor'
import { ActionButton } from './action-button'
import { ActionIcon } from './action-icon'
export function CameraActions({ hideOrbit = false }: { hideOrbit?: boolean }) {
  const { t: uiText } = useI18n()

  // Orbit stays useful in 2D-only (it spins the synced floorplan view), but
  // top view only tilts the hidden 3D camera — pointless without the canvas.
  const is2dOnly = useEditor((s) => s.viewMode === '2d')

  const goToTopView = () => {
    emitter.emit('camera-controls:top-view')
  }

  const orbitCW = () => {
    emitter.emit('camera-controls:orbit-cw')
  }

  const orbitCCW = () => {
    emitter.emit('camera-controls:orbit-ccw')
  }

  return (
    <div className="flex items-center gap-1">
      {!hideOrbit && (
        <>
          {/* Orbit CCW */}
          <ActionButton
            className="group hover:bg-white/5"
            label={uiText('Orbit Left')}
            onClick={orbitCCW}
            size="icon"
            variant="ghost"
          >
            <ActionIcon alt={uiText('Orbit Left')} src="/icons/rotate.webp" mirrored />
          </ActionButton>

          {/* Orbit CW */}
          <ActionButton
            className="group hover:bg-white/5"
            label={uiText('Orbit Right')}
            onClick={orbitCW}
            size="icon"
            variant="ghost"
          >
            <ActionIcon alt={uiText('Orbit Right')} src="/icons/rotate.webp" />
          </ActionButton>
        </>
      )}

      {/* Top View */}
      {!is2dOnly && (
        <ActionButton
          className="group hover:bg-white/5"
          label={uiText('Top View')}
          onClick={goToTopView}
          size="icon"
          variant="ghost"
        >
          <ActionIcon alt={uiText('Top View')} src="/icons/topview.webp" />
        </ActionButton>
      )}
    </div>
  )
}

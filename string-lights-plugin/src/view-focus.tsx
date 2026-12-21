'use client'
import { useScene } from '@pascal-app/core'
import { useEditor } from '@pascal-app/editor'
import { createSceneSurfaceQuery } from '@pascal-app/editor/surfaces'
import { pickViewFocus, registerViewFocus } from '@pascal-app/viewer'
import { useFrame, useThree } from '@react-three/fiber'
import { type ReactNode, useLayoutEffect, useMemo, useRef } from 'react'
import { type Group, Raycaster, Vector2, Vector3 } from 'three'
import type { Vec3 } from './schema'
import { lightSurfaceScope } from './surface-scope'

type ReadPoint = (out: Vector3) => Vector3 | undefined

export function LightViewFocus({
  children,
  passive,
  readPoint,
  guide,
  levelId,
}: {
  children?: ReactNode
  passive?: boolean
  readPoint: ReadPoint
  guide?: Vec3[][]
  levelId?: string | null
}) {
  const { scene, camera, invalidate, size } = useThree()
  const enabled = useEditor((s) => !s.isPreviewMode && !s.isCaptureMode && s.viewMode !== '2d')
  const marker = useRef<Group>(null)
  const active = useRef<Vector3 | undefined>(undefined)
  const { world, ndc, ray, centre } = useMemo(
    () => ({
      world: new Vector3(),
      ndc: new Vector3(),
      ray: new Raycaster(),
      centre: new Vector2(),
    }),
    [],
  )
  useFrame(() => {
    if (!enabled) return
    let point = readPoint(world)
    // A close-up may move the initial pick out of frame. Keep both the grip
    // and the fade on the same visible section until that pick returns.
    if (point) ndc.copy(point).project(camera)
    if (guide && (!point || Math.max(Math.abs(ndc.x), Math.abs(ndc.y), Math.abs(ndc.z)) > 1)) {
      ray.setFromCamera(centre, camera)
      point = pickViewFocus(camera, ray.ray, centre, size, guide, Infinity)
    }
    active.current = point
    if (marker.current && point) {
      marker.current.position.copy(point)
      marker.current.updateWorldMatrix(true, true)
    }
  })
  useLayoutEffect(() => {
    invalidate()
  })
  useLayoutEffect(() => {
    if (!enabled || passive) return
    const surfaces = () =>
      createSceneSurfaceQuery(lightSurfaceScope({ surfaceTargets: [] }, levelId))
    let cast = surfaces()
    const unsubscribe = useScene.subscribe((next, old) => {
      if (next.nodes !== old.nodes) cast = surfaces()
    })
    const detach = registerViewFocus(scene, {
      camera,
      point: () => active.current,
      passThrough: true,
      cast: (ray, far, onSurface) => cast(ray, far, onSurface),
    })
    invalidate()
    return () => {
      detach()
      unsubscribe()
      invalidate()
    }
  }, [scene, camera, enabled, invalidate, levelId, passive])
  return children && enabled ? <group ref={marker}>{children}</group> : null
}

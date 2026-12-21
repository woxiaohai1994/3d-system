'use client'
import { OVERLAY_LAYER } from '@pascal-app/viewer'
import { useEffect, useMemo } from 'react'
import { BufferGeometry, Vector3 } from 'three'
import { LineBasicNodeMaterial } from 'three/webgpu'
import { buildCable, cableRuns } from './layout'
import { editableHandle, isBrokenSpan } from './light-path'
import { isStringLight, type LightSettings } from './schema'
import { useLightEnvironment } from './use-light-environment'

// Thin wire is often smaller than one pixel. Use the editor overlay layer
// while drafting/selected so the physical wire and exported light stay thin.
export function PathGuide({
  value,
  selected,
  invalid = false,
}: {
  value: LightSettings
  selected?: number
  invalid?: boolean
}) {
  const environment = useLightEnvironment(isStringLight(value) ? value : undefined)
  // biome-ignore lint/correctness/useExhaustiveDependencies: cableRuns reads current scene surfaces even when the selected light stays fixed.
  const geometry = useMemo(() => {
    if (value.canopy) {
      const vertices: Vector3[] = []
      for (const i of [0, 2]) {
        if (value.points[i + 1] && !isBrokenSpan(value, i))
          vertices.push(new Vector3(...value.points[i]!), new Vector3(...value.points[i + 1]!))
      }
      return vertices.length ? new BufferGeometry().setFromPoints(vertices) : null
    }
    const spans = value.missingSupports?.length ? ([] as number[]) : undefined
    const cable = buildCable(value, spans)
    const vertices: Vector3[] = []
    for (const samples of cableRuns(value, cable, spans))
      for (let i = 1; i < samples.length; i++)
        vertices.push(new Vector3(...samples[i - 1]!), new Vector3(...samples[i]!))
    return vertices.length ? new BufferGeometry().setFromPoints(vertices) : null
  }, [value, environment])
  const arms = useMemo(() => {
    const i = selected ?? value.points.length - 1
    const p = value.points[i]
    if (!p || value.points.length < 2) return null
    const vertices: Vector3[] = []
    for (const side of ['incoming', 'outgoing'] as const) {
      const handle = editableHandle(value, i, side)
      if (handle) vertices.push(new Vector3(...p), new Vector3(...p).add(new Vector3(...handle)))
    }
    return vertices.length ? new BufferGeometry().setFromPoints(vertices) : null
  }, [selected, value])
  const canopy = !!value.canopy
  const wire = useMemo(
    () =>
      new LineBasicNodeMaterial({
        color: invalid ? '#ff4129' : canopy ? '#45dcb0' : '#ad65ff',
        depthTest: true,
        depthWrite: false,
      }),
    [invalid, canopy],
  )
  const handle = useMemo(
    () => new LineBasicNodeMaterial({ color: '#fbbf24', depthTest: false, depthWrite: false }),
    [],
  )
  useEffect(() => () => geometry?.dispose(), [geometry])
  useEffect(() => () => arms?.dispose(), [arms])
  useEffect(() => () => wire.dispose(), [wire])
  useEffect(() => () => handle.dispose(), [handle])
  return (
    <group userData={{ cameraHelper: true }}>
      {geometry && (
        <lineSegments
          layers={OVERLAY_LAYER}
          geometry={geometry}
          material={wire}
          raycast={() => {}}
          dispose={null}
        />
      )}
      {arms && (
        <lineSegments
          layers={OVERLAY_LAYER}
          geometry={arms}
          material={handle}
          raycast={() => {}}
          dispose={null}
        />
      )}
    </group>
  )
}

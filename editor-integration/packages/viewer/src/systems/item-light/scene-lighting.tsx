'use client'
import { getScenePlaybackTime, registerScenePlaybackSampler } from '@pascal-app/core'
import { useFrame, useThree } from '@react-three/fiber'
import { useCallback, useLayoutEffect, useMemo } from 'react'
import type { WebGPURenderer } from 'three/webgpu'
import { useSceneAtmosphere } from '../../components/viewer/scene-atmosphere'
import { invalidateLighting } from '../../lib/lighting-demand'
import { duskAmount, getSceneLook, sunHeight } from '../../lib/scene-look'
import useViewer, { sceneLightsEnabled } from '../../store/use-viewer'
import { createEmitterSync } from './emitters'
import { ProductLight, ProductLightNode } from './product-light'
import { productProgram } from './product-program'

export function SceneLighting() {
  const renderer = useThree((s) => s.gl) as unknown as WebGPURenderer
  const scene = useThree((s) => s.scene)
  const camera = useThree((s) => s.camera)
  const clock = useThree((s) => s.clock)
  const pool = useMemo(createEmitterSync, [])
  const committed = useViewer(sceneLightsEnabled)
  const program = productProgram(scene)
  const sky = useSceneAtmosphere()
  const hdr =
    (renderer.backend as { isWebGPUBackend?: boolean } | undefined)?.isWebGPUBackend === true
  const sync = useCallback(
    (time: number | null) => {
      if (!renderer.library) return
      if (program.advance(clock.elapsedTime, getSceneLook(), time))
        renderer.initTexture(program.map)
      const dusk = duskAmount(sunHeight(sky))
      // The window pass reads the store immediately, while item and strand
      // anchors attach in React layout effects. Never rebuild from windows alone.
      const enabled = committed && sceneLightsEnabled(useViewer.getState())
      const field = pool.sync(scene, dusk, hdr, enabled, camera)
      if (field) {
        invalidateLighting(scene)
        renderer.initTexture(field.beams.node.value)
        renderer.initTexture(field.index.node.value)
        renderer.initTexture(field.positions.node.value)
        renderer.initTexture(field.flux.node.value)
        renderer.initTexture(field.spill.value)
      }
    },
    [camera, clock, pool, program, renderer, scene, sky, hdr, committed],
  )
  useLayoutEffect(() => {
    if (!renderer.library) return
    if (!renderer.library.getLightNodeClass(ProductLight))
      renderer.library.addLight(ProductLightNode, ProductLight)
    return () => {
      pool.dispose()
      program.map.dispose()
    }
  }, [pool, program, renderer])
  useLayoutEffect(() => registerScenePlaybackSampler(sync, 20), [sync])
  useFrame(() => sync(getScenePlaybackTime()), 11)
  return null
}

'use client'
import { useFrame, useThree } from '@react-three/fiber'
import { useLayoutEffect, useMemo } from 'react'
import type { WebGPURenderer } from 'three/webgpu'
import { createEmitterSync } from './emitters'
import { SurfaceLight, SurfaceLightNode } from './surface-light'

export function SceneLighting() {
  const renderer = useThree((s) => s.gl) as unknown as WebGPURenderer
  const pool = useMemo(createEmitterSync, [])
  useLayoutEffect(() => {
    if (!renderer.library) return
    if (!renderer.library.getLightNodeClass(SurfaceLight))
      renderer.library.addLight(SurfaceLightNode, SurfaceLight)
    return () => pool.dispose()
  }, [pool, renderer])
  useFrame(({ scene }) => {
    if (!renderer.library) return
    const light = pool.sync(scene)
    if (light?.visible) {
      // Static receivers skip their material uploads. Flush the shared
      // tables explicitly even when the only change is color or intensity.
      renderer.initTexture(light.index.node.value)
      renderer.initTexture(light.sources.node.value)
    }
  })
  return null
}

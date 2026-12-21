'use client'
import { useScene, type SiteNode, StudioDocument } from '@pascal-app/core'
import { useViewer, pauseViewport, temporarilyHideNodeTypes } from '@pascal-app/viewer'
import { useThree } from '@react-three/fiber'
import { CameraControlsImpl } from '@react-three/drei'
import { useLayoutEffect } from 'react'
import { OrthographicCamera, PerspectiveCamera, Vector3 } from 'three'
import { registerViewportSource, currentViewportSource } from './viewport-source'
import { useStudio } from './button'

export function StudioRuntime() {
  const get = useThree((s) => s.get)
  const open = useStudio((s) => s.open)
  useLayoutEffect(
    () =>
      registerViewportSource(() => {
        const { camera, controls } = get()
        if (!(camera instanceof PerspectiveCamera || camera instanceof OrthographicCamera))
          return null
        const orbit = controls instanceof CameraControlsImpl ? controls : undefined
        const target =
          orbit?.getTarget(new Vector3(), false) ??
          camera.getWorldDirection(new Vector3()).multiplyScalar(10).add(camera.position)
        return { camera, target, controls: orbit }
      }),
    [get],
  )

  useLayoutEffect(() => {
    if (!open) return
    const { scene, gl, invalidate } = get()
    const site = Object.values(useScene.getState().nodes).find(
      (n): n is SiteNode => n.type === 'site',
    )
    const source = currentViewportSource()
    const close = () => useStudio.setState({ open: false })
    if (!site || !source) {
      close()
      return
    }
    const previous = useViewer.getState()
    const frame = document.createElement('iframe')
    frame.title = '栎庭片场'
    frame.allow = 'fullscreen'
    frame.style.cssText =
      'position:fixed;inset:0;z-index:2147483646;width:100%;height:100%;border:0;background:#151919'
    let disposed = false
    let cleanup: (() => void) | undefined
    const resume = pauseViewport(scene)
    const show = temporarilyHideNodeTypes(['scan', 'guide', 'spawn'])
    let latest = JSON.stringify(site.studio)
    function save(value: unknown) {
      const state = useScene.getState()
      if (!site || state.readOnly || !state.nodes[site.id]) return
      const next = JSON.stringify(value)
      if (next === latest) return
      const studio = StudioDocument.parse(JSON.parse(next))
      state.updateNode(site.id, { studio })
      latest = next
    }
    async function start() {
      const { mount } = await import('./mount')
      if (disposed || !site || !source) return
      cleanup = await mount(frame, {
        scene,
        gl,
        source,
        site,
        save,
        close,
        white: !previous.textures && !previous.depthMode,
        alive: () => !disposed,
      })
      if (disposed) cleanup()
    }
    void start().catch((error) => {
      if (disposed) return
      console.error('片场加载失败', error)
      close()
      window.alert('无法打开片场。' + String(error).slice(0, 300))
    })
    return () => {
      disposed = true
      try {
        cleanup?.()
      } finally {
        // Removing a focused iframe directly can leave Chromium with no
        // focused document and suppress the next top-level blur event.
        if (document.activeElement === frame) frame.blur()
        frame.remove()
        show()
        useViewer.setState({ depthMode: previous.depthMode, textures: previous.textures })
        resume()
        invalidate()
      }
    }
  }, [open, get])
  return null
}

'use client'

import { type AssetInput, useScene } from '@pascal-app/core'
import { useEffect, useRef } from 'react'
import useEditor from '../../store/use-editor'

let mounted: { tool: string; asset: AssetInput } | null = null
let resumeDrag: (() => void) | null = null

// Inside the tool's Suspense boundary, after its pointer listeners have mounted.
// Loading the module alone doesn't guarantee that the first move will be observed.
export function CatalogToolReady() {
  const asset = useEditor((state) => state.selectedItem)
  const tool = useEditor((state) => state.tool)
  useEffect(() => {
    if (!asset || !tool) return
    mounted = { asset, tool }
    // A fast release must run after React finishes mounting and replaying effects.
    if (resumeDrag) queueMicrotask(() => resumeDrag?.())
    return () => {
      mounted = null
    }
  }, [asset, tool])
  return null
}

function viewport(event: PointerEvent) {
  return event.target instanceof Element
    ? event.target.closest('[data-pascal-viewer-3d] canvas, svg[data-pascal-floorplan-2d]')
    : null
}

export function useCatalogDrag() {
  const cleanup = useRef<(() => void) | null>(null)
  const dragged = useRef(false)
  useEffect(() => () => cleanup.current?.(), [])

  function start(down: PointerEvent, asset: AssetInput, tool: string, place: () => void) {
    if (!down.isPrimary || down.button !== 0) return
    cleanup.current?.()
    dragged.current = false
    if (down.pointerType === 'touch' || useScene.getState().readOnly) return

    const controller = new AbortController()
    const { signal } = controller
    const capture = { capture: true, signal }
    let last = down
    const ownsTool = () => {
      const editor = useEditor.getState()
      return editor.tool === tool && editor.selectedItem === asset
    }
    const endPlacement = () => {
      resumeDrag = null
      if (dragged.current && ownsTool()) useEditor.getState().setMode('select')
    }
    const cancel = () => {
      controller.abort()
      cleanup.current = null
      endPlacement()
    }
    cleanup.current = cancel

    function move(event: PointerEvent) {
      if (event.pointerId !== down.pointerId || last.type === 'pointerup') return
      if (!(event.buttons & 1)) return cancel()
      last = event
      if (dragged.current) return
      if (Math.hypot(event.clientX - down.clientX, event.clientY - down.clientY) < 5) return
      if (useScene.getState().readOnly) return cancel()
      dragged.current = true
      // The library swallows keyboard shortcuts while a card has focus.
      if (down.target instanceof Element) down.target.closest('button')?.blur()
      place()
      if (!ownsTool()) return cancel()
      if (mounted?.asset !== asset || mounted.tool !== tool) {
        resumeDrag = () => {
          if (!ownsTool()) return cancel()
          if (mounted?.asset !== asset || mounted.tool !== tool) return
          resumeDrag = null
          const target = viewport(last)
          if (!target) return
          if (last.type === 'pointerup') drop(target, last)
          else target.dispatchEvent(new PointerEvent('pointermove', last))
        }
      }
    }

    function drop(target: Element, event: PointerEvent) {
      controller.abort()
      if (target.isConnected && ownsTool() && !useScene.getState().readOnly) {
        // Use the same event path as click placement. Meshes commit on release,
        // the ground and plan on click. A cross-element drag has no viewport click.
        target.dispatchEvent(new PointerEvent('pointermove', event))
        if (target instanceof HTMLCanvasElement) {
          target.dispatchEvent(new PointerEvent('pointerup', event))
        }
        if (ownsTool()) target.dispatchEvent(new PointerEvent('click', event))
      }
      cancel()
    }

    function release(event: PointerEvent) {
      if (event.pointerId !== down.pointerId || event.button !== 0) return
      if (!dragged.current) return cancel()
      event.stopPropagation()
      last = event
      const target = viewport(event)
      if (!target || !ownsTool()) return cancel()
      if (!resumeDrag) drop(target, event)
    }
    window.addEventListener('pointermove', move, capture)
    window.addEventListener('pointerup', release, capture)
    window.addEventListener('pointercancel', cancel, capture)
    window.addEventListener('blur', cancel, { signal })
    window.addEventListener(
      'keydown',
      (event) => {
        if (event.key !== 'Escape') return
        // Still intercept the release: the mesh may receive it before React
        // has removed the cancelled tool's pointer handlers.
        if (dragged.current && last.type !== 'pointerup') endPlacement()
        else cancel()
      },
      capture,
    )
  }

  return { start, dragged }
}

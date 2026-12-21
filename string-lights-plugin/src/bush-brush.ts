import { sceneRegistry } from '@pascal-app/core'
import { createSceneSurfaceQuery } from '@pascal-app/editor/surfaces'
import { Vector3, type Ray } from 'three'
import { cellCount, dabBush } from './bush-coverage'
import { foliageSpace } from './foliage'
import { previewHost } from './quick-install'
import { useLightDraft } from './store'
import { lightSurfaceScope } from './surface-scope'

export function startBushBrush(
  e: PointerEvent,
  canvas: HTMLCanvasElement,
  levelId: string,
  rayAt: (x: number, y: number) => Ray,
  controls: { enabled: boolean } | null,
  done: () => void,
) {
  const before = useLightDraft.getState(),
    id = before.automatic,
    cover = before.settings.foliage
  const host = id && sceneRegistry.nodes.get(id)
  if (!id || !cover || !host) throw new Error('请等灌木载入后再涂抹。')
  const { box, inverse, accept } = foliageSpace(id, levelId, 'bush', host)
  const query = createSceneSurfaceQuery(lightSurfaceScope({ surfaceTargets: [] }, levelId))
  const center = box.getCenter(new Vector3()),
    size = box.getSize(new Vector3())
  const erase = before.brush === 'erase'
  const cells = new Set(
    cover.cells ?? (erase ? Array.from({ length: cellCount }, (_, i) => i) : []),
  )
  const rect = canvas.getBoundingClientRect()
  const trail = document.createElement('canvas')
  trail.width = rect.width
  trail.height = rect.height
  Object.assign(trail.style, {
    position: 'fixed',
    left: rect.left + 'px',
    top: rect.top + 'px',
    pointerEvents: 'none',
    zIndex: '20',
    opacity: '.54',
  })
  const ink = trail.getContext('2d')
  document.body.append(trail)
  let marked = false
  const paint = (x: number, y: number) => {
    if (x < rect.left || x > rect.right || y < rect.top || y > rect.bottom) return
    const hit = query(rayAt(x, y))
    if (!hit || hit.targetId !== id || !accept(hit.object)) return
    const p = new Vector3(...hit.point).applyMatrix4(inverse).sub(center).divide(size)
    if (
      !dabBush(
        cells,
        Math.atan2(p.z, p.x),
        (p.y + 0.5 - cover.bottom) / (cover.top - cover.bottom),
        erase,
      )
    )
      return
    marked = true
    if (ink) {
      ink.beginPath()
      ink.arc(x - rect.left, y - rect.top, 18, 0, 2 * Math.PI)
      ink.fillStyle = erase ? '#ff977c' : '#b599ff'
      ink.fill()
    }
  }
  let last = e
  const move = (next: PointerEvent) => {
    if (next.pointerId !== e.pointerId) return
    const dx = next.clientX - last.clientX,
      dy = next.clientY - last.clientY
    const steps = Math.min(32, Math.ceil(Math.hypot(dx, dy) / 12))
    for (let i = 1; i <= steps; i++)
      paint(last.clientX + (dx * i) / steps, last.clientY + (dy * i) / steps)
    last = next
  }
  const enabled = controls?.enabled
  const cleanup = () => {
    window.removeEventListener('pointermove', move, true)
    window.removeEventListener('pointerup', up, true)
    window.removeEventListener('pointercancel', cleanup, true)
    window.removeEventListener('blur', cleanup)
    trail.remove()
    if (controls) controls.enabled = enabled ?? true
    done()
  }
  const up = (next: PointerEvent) => {
    if (next.pointerId !== e.pointerId) return
    move(next)
    cleanup()
    if (useLightDraft.getState().settings !== before.settings) return
    try {
      if (!marked) throw new Error('请在上下边界之间，直接涂在可见的叶片上。')
      const values = Array.from(cells).sort((a, b) => a - b)
      if (cover.cells && values.join() === cover.cells.join()) return
      previewHost(id, 'outline', undefined, { ...cover, cells: values })
      useLightDraft.setState({ brushHistory: [...before.brushHistory.slice(-19), before.settings] })
    } catch (error) {
      useLightDraft.setState({ error: error instanceof Error ? error.message : String(error) })
    }
  }
  if (controls) controls.enabled = false
  window.addEventListener('pointermove', move, true)
  window.addEventListener('pointerup', up, true)
  window.addEventListener('pointercancel', cleanup, true)
  window.addEventListener('blur', cleanup)
  paint(e.clientX, e.clientY)
  return cleanup
}

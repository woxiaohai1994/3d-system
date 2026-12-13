import { DoorNode, WindowNode } from '@pascal-app/core'
import { cn } from '@pascal-app/editor'
import { buildDoorPreviewMesh, buildWindowPreviewMesh } from '@pascal-app/viewer'
import { Check } from 'lucide-react'
import { useEffect, useState } from 'react'
import {
  Box3,
  DirectionalLight,
  DoubleSide,
  HemisphereLight,
  Mesh,
  MeshStandardMaterial,
  OrthographicCamera,
  Scene,
  Vector3,
  WebGLRenderer,
} from 'three'

type Opening = DoorNode | WindowNode
// Use the editor's actual geometry. A single offscreen renderer is shared by
// the catalogue, never one canvas context per button.
let renderer: WebGLRenderer | undefined
const cache = new Map<string, string>()
const finishes = new Map<string, MeshStandardMaterial>()
function finish(slot: string) {
  const known = finishes.get(slot)
  if (known) return known
  const color =
    slot === 'glass'
      ? '#89bfd4'
      : slot === 'panel'
        ? '#c49a72'
        : slot === 'hardware'
          ? '#615d58'
          : '#eee8df'
  const material = new MeshStandardMaterial({ color, roughness: 0.65, side: DoubleSide })
  finishes.set(slot, material)
  return material
}
function thumbnail(node: Opening) {
  renderer ??= new WebGLRenderer({ alpha: true, antialias: true })
  renderer.setSize(192, 144, false)
  const scene = new Scene()
  const light = new DirectionalLight(0xfffaf1, 2.35)
  light.position.set(-4, 6, 5)
  scene.add(new HemisphereLight(0xffffff, 0xcad5ed, 1.75), light)
  const model = node.type === 'window' ? buildWindowPreviewMesh(node) : buildDoorPreviewMesh(node)
  const geometries = new Set<Mesh['geometry']>()
  const bounds = new Box3()
  const camera = new OrthographicCamera(-4 / 3, 4 / 3, 1, -1, 0.01, 100)
  camera.position.set(3, 1.8, 10)
  camera.lookAt(0, 0, 0)
  camera.updateMatrixWorld()
  model.updateMatrixWorld(true)
  // Exclude the root pick box and the wall cutout, and never mutate the
  // materials shared with the live scene or allocate a scene node.
  model.traverse((o) => {
    if (!(o instanceof Mesh)) return
    geometries.add(o.geometry)
    if (!o.visible || o === model || o.name === 'cutout' || !o.geometry.getAttribute('position'))
      return
    const m = new Mesh(o.geometry, finish(o.userData.slotId))
    m.applyMatrix4(o.matrixWorld)
    scene.add(m)
    const p = o.geometry.getAttribute('position')
    const v = new Vector3()
    for (let i = 0; i < p.count; i++)
      bounds.expandByPoint(
        v
          .fromBufferAttribute(p, i)
          .applyMatrix4(o.matrixWorld)
          .applyMatrix4(camera.matrixWorldInverse),
      )
  })
  try {
    const size = bounds.getSize(new Vector3())
    const center = bounds.getCenter(new Vector3())
    camera.zoom = 1.85 / Math.max(size.y, size.x * 0.75, 0.01)
    camera.translateX(center.x)
    camera.translateY(center.y)
    camera.updateProjectionMatrix()
    renderer.render(scene, camera)
    return renderer.domElement.toDataURL('image/png')
  } finally {
    for (const geo of geometries) geo.dispose()
  }
}

export function OpeningStyleCard({
  name,
  selected,
  onClick,
  preview,
  disabled = false,
}: {
  name: string
  selected: boolean
  onClick: () => void
  preview: (Partial<WindowNode> & { type: 'window' }) | (Partial<DoorNode> & { type: 'door' })
  disabled?: boolean
}) {
  const signature = JSON.stringify(preview)
  const [src, setSrc] = useState(() => cache.get(signature))
  useEffect(() => {
    const known = cache.get(signature)
    if (known) {
      setSrc(known)
      return
    }
    const frame = requestAnimationFrame(() => {
      try {
        const params = JSON.parse(signature)
        const url = thumbnail(
          params.type === 'window' ? WindowNode.parse(params) : DoorNode.parse(params),
        )
        if (cache.size >= 96) cache.delete(cache.keys().next().value!)
        cache.set(signature, url)
        setSrc(url)
      } catch (error) {
        console.warn('Opening thumbnail unavailable', error)
      }
    })
    return () => cancelAnimationFrame(frame)
  }, [signature])
  return (
    <button
      type="button"
      aria-pressed={selected}
      title={name}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        'relative flex min-w-0 flex-col items-center gap-1 rounded-lg border px-1 py-1.5 text-xs transition-colors focus-visible:outline-2 focus-visible:outline-orange-400 disabled:opacity-50',
        selected
          ? 'border-orange-400 bg-orange-400/10 text-foreground'
          : 'border-border/60 bg-muted/30 text-muted-foreground hover:bg-accent hover:text-foreground',
      )}
    >
      <span className="flex w-full justify-center" style={{ height: 54 }}>
        {src && (
          <img src={src} alt="" draggable={false} className="h-full max-w-full object-contain" />
        )}
      </span>
      <span className="max-w-full text-center font-medium leading-tight">{name}</span>
      {selected && (
        <Check
          size={13}
          strokeWidth={3}
          className="absolute top-1 right-1 text-orange-400"
          aria-hidden
        />
      )}
    </button>
  )
}

'use client'

import { type AnyNode, sceneRegistry, useRegistryVersion } from '@pascal-app/core'
import { Box, Check } from 'lucide-react'
import { createContext, type ReactNode, useEffect, useState } from 'react'
import {
  Box3,
  BufferGeometry,
  DirectionalLight,
  DoubleSide,
  HemisphereLight,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  OrthographicCamera,
  Scene,
  Vector3,
  WebGLRenderer,
} from 'three'
import {
  buildPreview,
  type ComponentPreview,
  type PreviewModel,
} from '../../../lib/component-preview'
import { cn } from '../../../lib/utils'

export {
  type ComponentPreview,
  THUMBNAIL_EXTENSION,
  type ThumbnailSpec,
} from '../../../lib/component-preview'

export const InspectorKind = createContext<string | undefined>(undefined)

// One renderer for the entire library. Only PNGs live in the bounded cache.
let renderer: WebGLRenderer | undefined
const cache = new Map<string, string>()
const materials = new Map<string, MeshStandardMaterial>()
function finish(slot: string) {
  const color =
    slot === 'glass'
      ? '#89bfd4'
      : slot === 'panel'
        ? '#c49a72'
        : slot === 'hardware'
          ? '#615d58'
          : '#eee8df'
  let mat = materials.get(color)
  if (!mat) {
    mat = new MeshStandardMaterial({ color, roughness: 0.65, side: DoubleSide })
    materials.set(color, mat)
  }
  return mat
}

function renderModel(source: PreviewModel, live: boolean) {
  const scene = new Scene()
  const camera = new OrthographicCamera(-4 / 3, 4 / 3, 1, -1, 0.01, 100)
  const light = new DirectionalLight(0xfffaf1, 2.35)
  light.position.set(-4, 6, 5)
  scene.add(new HemisphereLight(0xffffff, 0xcad5ed, 1.75), light)
  const model = source instanceof BufferGeometry ? new Mesh(source, finish('')) : source
  const bounds = new Box3()
  const allocated = new Set<BufferGeometry>()
  const meshes: Mesh[] = []
  // Reuse the visible shape, never attach, reposition or dispose a live mesh.
  try {
    if (!live) model.updateMatrixWorld(true)
    const inverse = live ? model.matrixWorld.clone().invert() : new Matrix4()
    model.traverseVisible((o) => {
      if (!(o instanceof Mesh) || o.name === 'cutout' || !o.geometry?.attributes.position?.count)
        return
      const m = Array.isArray(o.material) ? o.material : [o.material]
      if (
        m.every((mat) => mat?.visible === false || mat?.opacity === 0 || mat?.colorWrite === false)
      )
        return
      const geometry = live ? o.geometry.clone() : o.geometry
      allocated.add(geometry)
      if (!geometry.boundingBox) geometry.computeBoundingBox()
      const mesh = new Mesh(geometry, finish(o.userData.slotId))
      mesh.applyMatrix4(new Matrix4().multiplyMatrices(inverse, o.matrixWorld))
      mesh.updateMatrixWorld()
      bounds.union(geometry.boundingBox.clone().applyMatrix4(mesh.matrixWorld))
      meshes.push(mesh)
      scene.add(mesh)
    })
    if (!meshes.length || bounds.isEmpty()) return
    const radius = bounds.getSize(new Vector3()).length()
    if (!Number.isFinite(radius) || !radius) return
    const target = bounds.getCenter(new Vector3())
    const flat = bounds.max.z - bounds.min.z < radius * 0.2
    camera.position
      .set(flat ? 3 : 6, flat ? 1.8 : 5, 10)
      .normalize()
      .multiplyScalar(radius * 2)
      .add(target)
    camera.near = radius * 0.01
    camera.far = radius * 4
    camera.lookAt(target)
    camera.updateMatrixWorld()
    bounds.makeEmpty()
    for (const mesh of meshes) {
      const transform = new Matrix4().multiplyMatrices(camera.matrixWorldInverse, mesh.matrixWorld)
      bounds.union(mesh.geometry.boundingBox!.clone().applyMatrix4(transform))
    }
    const size = bounds.getSize(new Vector3()),
      center = bounds.getCenter(new Vector3())
    camera.zoom = 1.86 / Math.max(size.y, size.x * 0.75, 0.0001)
    camera.translateX(center.x)
    camera.translateY(center.y)
    camera.updateProjectionMatrix()
    if (!renderer) {
      renderer = new WebGLRenderer({ alpha: true, antialias: true })
      renderer.setSize(192, 144, false)
    }
    renderer.render(scene, camera)
    return renderer.domElement.toDataURL('image/png')
  } finally {
    for (const g of allocated) g.dispose()
  }
}

const queue = new Set<() => void>()
function pump() {
  const task = queue.values().next().value
  if (!task) return
  queue.delete(task)
  task()
  if (queue.size) requestAnimationFrame(pump)
}

export function ComponentThumbnail({
  src,
  preview,
  live,
  alt = '',
  className,
  fallback,
}: {
  src?: string | null
  preview?: ComponentPreview
  live?: AnyNode
  alt?: string
  className?: string
  fallback?: ReactNode
}) {
  const revision = useRegistryVersion()
  const params = preview ? JSON.stringify(preview) : ''
  const key = `${revision}:${params}`
  const [failed, setFailed] = useState<string>()
  const [result, setResult] = useState<{ key: string; node?: AnyNode; url?: string }>()
  const direct = src && src !== failed ? src : undefined
  useEffect(() => {
    if (direct || (!live && !params)) return
    if (!live && cache.has(key)) {
      setResult({ key, url: cache.get(key) })
      return
    }
    const job = () => {
      try {
        const model = live ? sceneRegistry.nodes.get(live.id) : buildPreview(JSON.parse(params))
        if (!model) return
        const url = typeof model === 'string' ? model : renderModel(model, !!live)
        if (!url) return
        if (!live) {
          if (cache.size >= 128) cache.delete(cache.keys().next().value!)
          cache.set(key, url)
        }
        setResult({ key, node: live, url })
      } catch (error) {
        console.warn('Component thumbnail unavailable', error)
      }
    }
    // Wait for a drag to settle and for the viewer to rebuild selected geometry.
    const enqueue = () => {
      if (!queue.size) requestAnimationFrame(pump)
      queue.add(job)
    }
    const timer = live ? setTimeout(enqueue, 150) : undefined
    if (!live) enqueue()
    return () => {
      clearTimeout(timer)
      queue.delete(job)
    }
  }, [key, params, live, direct])
  const url =
    direct ?? (result?.key === key && result.node?.id === live?.id ? result.url : undefined)
  if (!url || url === failed)
    return fallback ?? <Box aria-hidden className={cn('text-muted-foreground/60', className)} />
  return (
    <img
      alt={alt}
      className={className}
      draggable={false}
      src={url}
      loading="lazy"
      onError={() => setFailed(url)}
    />
  )
}

export function ComponentStyleCard({
  name,
  selected,
  onClick,
  preview,
  src,
  disabled = false,
}: {
  name: string
  selected: boolean
  onClick: () => void
  preview?: ComponentPreview
  src?: string | null
  disabled?: boolean
}) {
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
        <ComponentThumbnail
          src={src}
          preview={preview}
          className="h-full max-w-full object-contain"
        />
      </span>
      <span className="line-clamp-2 max-w-full break-words text-center font-medium leading-tight">
        {name}
      </span>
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

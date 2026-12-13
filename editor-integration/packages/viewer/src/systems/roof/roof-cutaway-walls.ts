import {
  BoxGeometry,
  type BufferGeometry,
  FrontSide,
  Material,
  Mesh,
  type Object3D,
  Vector3,
} from 'three'
import {
  Brush,
  csgEvaluator,
  csgMaterials,
  ensureRenderableGeometryAttributes,
  INTERSECTION,
} from '../../lib/csg-utils'
import { getSceneHiddenReasons } from '../../lib/scene-visibility'

const INTERIOR = 2
const slots = Array.from({ length: 4 }, () => new Material())
const sectionCap = new Material()

// The CSG inner cutter leaves slot 2 on the inside skin. Keep its vertical
// triangles with their original winding: back-face culling then opens only
// the near sides, even in an orthographic view or on a rotated roof.
function insideWalls(source: BufferGeometry): BufferGeometry | undefined {
  const p = source.getAttribute('position')
  if (!p) return
  const indices: number[] = []
  const a = new Vector3(),
    b = new Vector3(),
    c = new Vector3()
  for (const group of source.groups) {
    if (group.materialIndex !== INTERIOR) continue
    for (let i = group.start; i < group.start + group.count; i += 3) {
      const ia = source.index?.getX(i) ?? i,
        ib = source.index?.getX(i + 1) ?? i + 1,
        ic = source.index?.getX(i + 2) ?? i + 2
      a.fromBufferAttribute(p, ia)
      b.fromBufferAttribute(p, ib).sub(a)
      c.fromBufferAttribute(p, ic).sub(a)
      b.cross(c)
      const area = b.length()
      if (area > 1e-10 && Math.abs(b.y) < 0.01 * area) indices.push(ia, ib, ic)
    }
  }
  if (!indices.length) return
  const walls = source.clone()
  walls.clearGroups()
  walls.setIndex(indices)
  return walls
}

// Take the low section from the finished shell so real wall thickness,
// doorways and gaps also survive a straight-down view.
function wallBase(source: BufferGeometry, walls: BufferGeometry): BufferGeometry | undefined {
  if (!source.boundingBox) source.computeBoundingBox()
  const box = source.boundingBox!
  let bottom = Infinity,
    top = -Infinity
  const p = walls.getAttribute('position')
  for (const vertex of walls.index!.array) {
    const y = p.getY(vertex)
    bottom = Math.min(bottom, y)
    top = Math.max(top, y)
  }
  if (bottom > box.min.y + 0.001 || top - bottom < 0.05) return
  const height = Math.min(0.2, (top - bottom) * 0.1)
  const size = box.getSize(new Vector3())
  const center = box.getCenter(new Vector3())
  const sourceBrush = new Brush(ensureRenderableGeometryAttributes(source.clone()), slots)
  const clip = new Brush(
    ensureRenderableGeometryAttributes(new BoxGeometry(size.x + 2, height + 1, size.z + 2)),
    sectionCap,
  )
  clip.position.set(center.x, bottom + (height - 1) / 2, center.z)
  clip.updateMatrixWorld()
  try {
    const result = csgEvaluator.evaluate(sourceBrush, clip, INTERSECTION)
    const materials = csgMaterials(result)
    // The retained inside skin already draws the inside of the low section.
    result.geometry.groups = result.geometry.groups.filter(
      (g) => materials[g.materialIndex ?? 0] !== slots[INTERIOR],
    )
    for (const group of result.geometry.groups) {
      const material = materials[group.materialIndex ?? 0]!
      group.materialIndex = material === sectionCap ? INTERIOR : slots.indexOf(material)
    }
    return result.geometry
  } catch (error) {
    // A malformed shell may not be a closed CSG solid. Its existing vertical
    // faces are still usable even when the capped low section cannot be built.
    console.warn('[RoofCutaway] Could not section the base of the roof shell', error)
    return undefined
  } finally {
    sourceBrush.geometry.dispose()
    clip.geometry.dispose()
  }
}

type Display = {
  source: BufferGeometry
  originalMaterial?: Material
  frontMaterial?: Material
  inside?: Mesh
  base?: Mesh
}

export class RoofCutawayWalls {
  private displays = new Map<Mesh, Display>()

  update(mesh: Mesh) {
    let display = this.displays.get(mesh)
    if (!Array.isArray(mesh.material) || !mesh.material[INTERIOR]) {
      if (display) this.remove(mesh, display)
      return
    }
    if (display?.source !== mesh.geometry) {
      if (display) this.remove(mesh, display)
      display = { source: mesh.geometry }
      this.displays.set(mesh, display)
      const geometry = insideWalls(mesh.geometry)
      if (!geometry) return
      display.inside = new Mesh(geometry, mesh.material[INTERIOR])
      const base = wallBase(mesh.geometry, geometry)
      if (base) display.base = new Mesh(base, mesh.material)
      for (const part of [display.inside, display.base]) {
        if (!part) continue
        part.name = 'roof-cutaway-walls'
        part.userData.pascalExport = 'strip'
        part.receiveShadow = mesh.receiveShadow
        mesh.add(part)
      }
    }
    if (!display.inside) return
    const material = mesh.material[INTERIOR]
    if (display.originalMaterial !== material) {
      display.frontMaterial?.dispose()
      display.frontMaterial = material.side === FrontSide ? undefined : material.clone()
      if (display.frontMaterial) display.frontMaterial.side = FrontSide
      display.originalMaterial = material
      display.inside.material = display.frontMaterial ?? material
    }
    const visible = getSceneHiddenReasons(mesh).every((reason) => reason === 'roof-cutaway')
    display.inside.visible = visible
    if (display.base) {
      display.base.visible = visible
      display.base.material = mesh.material
    }
  }

  releaseExcept(active: Set<Object3D>) {
    for (const [mesh, display] of this.displays) {
      if (!active.has(mesh)) this.remove(mesh, display)
    }
  }

  private remove(mesh: Mesh, display: Display) {
    for (const part of [display.inside, display.base]) {
      if (!part) continue
      part.removeFromParent()
      part.geometry.dispose()
    }
    display.frontMaterial?.dispose()
    this.displays.delete(mesh)
  }
}

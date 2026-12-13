import { BoxGeometry, type BufferGeometry, Material, type Mesh } from 'three'
import {
  Brush,
  csgEvaluator,
  csgMaterials,
  ensureRenderableGeometryAttributes,
  SUBTRACTION,
} from '../../lib/csg-utils'

export type WallCutawaySpan = readonly [number, number]
const slots: Material[] = [new Material()]
const sections = new WeakMap<
  Mesh,
  {
    source: BufferGeometry
    clipped: BufferGeometry
    spans: readonly WallCutawaySpan[]
    restore: () => void
  }
>()

export function sameCutawaySpans(
  a: readonly WallCutawaySpan[],
  b: readonly WallCutawaySpan[],
): boolean {
  return (
    a === b ||
    (a.length === b.length &&
      a.every(([lo, hi], index) => lo === b[index]![0] && hi === b[index]![1]))
  )
}

export function getUncutWallGeometry(mesh: Mesh): BufferGeometry {
  const section = sections.get(mesh)
  return section && section.clipped === mesh.geometry ? section.source : mesh.geometry
}

export function applyWallSections(mesh: Mesh, spans: readonly WallCutawaySpan[]): void {
  const previous = sections.get(mesh)
  if (previous?.clipped === mesh.geometry && sameCutawaySpans(previous.spans, spans)) return
  previous?.restore()
  if (!spans.length) return
  const source = mesh.geometry
  const position = source.getAttribute('position')
  if (!position || position.count < 3) return
  if (!source.boundingBox) source.computeBoundingBox()
  const box = source.boundingBox!
  const cuts = spans.filter(([lo, hi]) => lo < box.max.x && hi > box.min.x)
  if (!cuts.length || box.isEmpty()) return
  // CSG may index its operands. Work on a detached copy and map the generated cap to slot zero.
  const lastSlot = source.groups.reduce((max, group) => Math.max(max, group.materialIndex ?? 0), 0)
  while (slots.length <= lastSlot) slots.push(new Material())
  let body = new Brush(
    ensureRenderableGeometryAttributes(source.clone()),
    slots.slice(0, lastSlot + 1),
  )
  for (const [lo, hi] of cuts) {
    const from = Math.max(box.min.x - 1, lo),
      to = Math.min(box.max.x + 1, hi)
    const cutter = new Brush(
      ensureRenderableGeometryAttributes(
        new BoxGeometry(to - from, box.max.y - box.min.y + 2, box.max.z - box.min.z + 2),
      ),
      slots[0],
    )
    cutter.position.set((from + to) / 2, (box.min.y + box.max.y) / 2, (box.min.z + box.max.z) / 2)
    cutter.updateMatrixWorld()
    const result = csgEvaluator.evaluate(body, cutter, SUBTRACTION)
    cutter.geometry.dispose()
    body.geometry.dispose()
    body = result
  }
  const clipped = body.geometry
  const materials = csgMaterials(body)
  for (const group of clipped.groups)
    group.materialIndex = slots.indexOf(materials[group.materialIndex ?? 0]!)
  clipped.userData.built = source.userData.built
  mesh.geometry = clipped
  const restore = () => {
    source.removeEventListener('dispose', restore)
    if (mesh.geometry === clipped) mesh.geometry = source
    sections.delete(mesh)
    clipped.dispose()
  }
  source.addEventListener('dispose', restore)
  sections.set(mesh, { source, clipped, spans, restore })
}

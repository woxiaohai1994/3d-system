import { customProfile, lineRange, straightForm, type LineForm } from './line-form'
import type { LightSettings } from './schema'

export type ShapeChange = Pick<LineForm, 'kind'> | Pick<LineForm, 'count'> | Pick<LineForm, 'depth'>

export function shapeOf(n: LightSettings): LineForm {
  if (n.lineForm) return n.lineForm
  if (n.curve === 'sag') return { ...straightForm, kind: 'drape', depth: n.sag }
  if (n.curve !== 'straight' || n.spanKinds?.length) return { ...straightForm, kind: 'custom' }
  return straightForm
}

export function batchShape(n: LightSettings, change: ShapeChange): Partial<LightSettings> {
  const current = shapeOf(n)
  if (!('kind' in change)) return { lineForm: { ...current, ...change } }
  if (change.kind === 'custom') {
    if (current.kind === 'custom') return {}
    return { lineForm: customProfile(current, lineRange(n, current).sites) }
  }
  // Shape presets share a profile, never the first strand's cut points or supports.
  const { from, to, snap } = current
  return {
    curve: 'straight',
    spanKinds: [],
    spanSag: [],
    tangents: [],
    lineForm: { ...straightForm, from, to, snap, kind: change.kind },
  }
}

import {
  type AnyNode,
  type AnyNodeDefinition,
  type AnyNodeId,
  type GeometryContext,
  getEffectiveNode,
  nodeRegistry,
  useScene,
} from '@pascal-app/core'
import type { BufferGeometry, Object3D } from 'three'

export type ComponentPreview = { type: string; [key: string]: unknown }
export type PreviewModel = BufferGeometry | Object3D
export type ThumbnailSpec<N = AnyNode> = {
  sample?: Partial<N>
  build?: (node: N) => PreviewModel | null
  image?: (node: N) => string | undefined
  /** Custom inspectors can opt into the same picker without owning rendering or cache state. */
  styles?: (node: N) => readonly {
    id: string
    label: string
    patch: Partial<N>
    selected: boolean
    thumbnail?: string
  }[]
  fields?: readonly string[]
}
export const THUMBNAIL_EXTENSION = 'editor:thumbnail'

export function thumbnailSpec(def?: AnyNodeDefinition) {
  return def?.extensions?.[THUMBNAIL_EXTENSION] as ThumbnailSpec | undefined
}

export function canPreview(def?: AnyNodeDefinition) {
  const spec = thumbnailSpec(def)
  return !!(spec?.build || spec?.image || def?.geometry)
}

export function previewField(def: AnyNodeDefinition | undefined, key: string) {
  const fields = thumbnailSpec(def)?.fields
  if (fields) return fields.includes(key)
  // Enum values such as a circuit, installation side or a unit are not silhouettes.
  return (
    canPreview(def) &&
    /(?:style|type|shape|profile|design|variant|preset|species|model|pattern|cap|shape2)$/i.test(
      key,
    )
  )
}

export function buildPreview(params: ComponentPreview) {
  const def = nodeRegistry.get(params.type)
  if (!def || !canPreview(def)) return null
  // Never reuse a live ID or resolve scene references for a catalogue sample.
  const spec = thumbnailSpec(def)
  const input = { ...def.defaults(), ...spec?.sample, ...params, id: undefined, parentId: null }
  const node = def.schema.parse(input) as AnyNode
  const image = spec?.image?.(node)
  if (image) return image
  if (spec?.build) return spec.build(node)
  const ctx: GeometryContext = {
    children: [],
    siblings: [],
    parent: null,
    resolve: () => undefined,
  }
  return def.geometry?.(node, ctx) ?? null
}

// A custom panel may split an enum across multiple rows. Only infer its key
// when a single declared field accepts the whole row.
export function segmentedField(kind: string | undefined, values: readonly string[]) {
  const def = kind ? nodeRegistry.get(kind) : undefined
  if (!def || !canPreview(def) || !values.length) return
  const matches = Object.keys(def.schema.shape).filter((key) => {
    if (!previewField(def, key)) return false
    const field = def.schema.shape[key]
    return values.every((v) => field.safeParse(v).success) && !field.safeParse('__other__').success
  })
  return matches.length === 1 ? matches[0] : undefined
}

export function applyInspectorPatch(selectedId: AnyNodeId, patch: Partial<AnyNode>) {
  const scene = useScene.getState()
  const source = scene.nodes[selectedId]
  const node = source ? getEffectiveNode(source) : undefined
  if (!node || scene.readOnly) return
  const parametrics = nodeRegistry.get(node.type)?.parametrics
  if (parametrics?.derive) {
    const next = { ...node, ...patch } as AnyNode
    patch = { ...patch, ...parametrics.derive(next, patch, node as AnyNode) }
  }
  // Bundle the edited node + any reconcile follow-ups into ONE
  // updateNodes call so a single inspector edit is a single undo step.
  const updates: { id: AnyNodeId; data: Partial<AnyNode> }[] = [{ id: selectedId, data: patch }]
  if (parametrics?.reconcile) {
    const next = { ...node, ...patch } as AnyNode
    updates.push(...parametrics.reconcile(node as AnyNode, next))
  }
  scene.updateNodes(updates)
}

import { type AnyNode, type AnyNodeId, useScene } from '@pascal-app/core'
import { captureLightAnchor, captureLightAttachments } from './attachment'
import { independent, join, locked, type Layer } from './light-layers'
import { stakePaths } from './boundary-layout'
import { refitRimRadius } from './item-rim'
import { refitRail } from './fence-refit'
import { isFoliage } from './foliage'
import { changeFrameProduct } from './frame-guide'
import { geometryKey, isLightingOnly } from './geometry'
import { installationRule, zoneAccepts } from './light-zones'
import { assertLightLayout } from './placement-check'
import { liveLightContext, resolveLightNode, validateBlendRelations } from './resolved-light'
import { isStringLight, LightSettings, parseLightSettings, StringLightNode } from './schema'

function assertZoneLayout(value: LightSettings) {
  const zone = value.lightZone
  if (!zone) return
  if (zone.rule !== installationRule(value) || !zoneAccepts(zone, value.fixture))
    throw new Error('请为当前布灯区域选择兼容的布置方式和灯款。')
}

function assertFoliageLayout(value: LightSettings, previous?: LightSettings) {
  if (previous?.foliage && (!value.foliage || (previous.foliage.density && !value.foliage.density)))
    throw new Error('请通过「调整枝叶范围」重新布灯。')
  if (!value.foliage) return
  if (
    value.mode !== 'path' ||
    value.fixture !== 'strand' ||
    value.canopy ||
    value.winding ||
    value.blend
  )
    throw new Error('枝叶布灯仅支持普通灯串。')
  if (!value.foliage.density) throw new Error('请在模型上选择枝叶范围。')
  const owner = value.surfaceTargets[0]
  if (
    !isFoliage(value.quickMount) ||
    value.surfaceTargets.length !== 1 ||
    value.closed ||
    value.curve !== 'straight' ||
    value.cableVisible ||
    value.missingSupports?.length ||
    value.anchors.length !== value.points.length ||
    value.anchors.some(
      (a, i) => a.nodeId !== owner || a.index !== i || !a.normal || !Math.hypot(...a.normal),
    )
  )
    throw new Error('枝叶灯需要保留每颗灯的附着位置和方向，请通过「调整枝叶范围」重新布灯。')
}

export function createLightNode(input: unknown, parentId: string, name = '灯串'): StringLightNode {
  const settings = parseLightSettings(input)
  assertZoneLayout(settings)
  assertFoliageLayout(settings)
  if (settings.mode === 'scatter') settings.cableVisible = false
  if (
    settings.mode === 'path' &&
    settings.points.every((p) => p.every((v, i) => v === settings.points[0]![i]))
  )
    throw new Error('路径需要至少两个不同的位置。')
  return StringLightNode.parse({ ...settings, parentId, name })
}
export function changeLightNode(
  current: StringLightNode,
  input: unknown,
  nodes = useScene.getState().nodes,
): StringLightNode {
  return applyLightPatch(current, parseLightPatch(input), nodes)
}
function applyLightPatch(
  current: StringLightNode,
  patch: Partial<LightSettings>,
  nodes: ReturnType<typeof useScene.getState>['nodes'],
): StringLightNode {
  // Coverage edits replace both arrays together. A path/transform patch alone
  // would separate the sampled lights from the positions stored on the plant.
  if (
    current.foliage &&
    (patch.foliage || patch.points || patch.anchors || patch.position || patch.rotation) &&
    !(patch.foliage && patch.points && patch.anchors)
  )
    throw new Error('请通过「调整枝叶范围」重新布灯。')
  if (patch.mode !== undefined && patch.mode !== current.mode) {
    patch.scatterAttachment = null
    patch.scatterFrame = null
    patch.missingSupports = undefined
  }
  if (current.blend && patch.blend === undefined) {
    if (patch.points || (patch.mode && patch.mode !== 'path')) patch.blend = null
    else if ('sag' in patch || 'spanSag' in patch || 'curve' in patch)
      patch.blend = { ...current.blend, followSag: false }
  }
  const node = StringLightNode.parse({
    ...current,
    ...patch,
    ...parseLightSettings({ ...current, ...patch }),
  })
  assertZoneLayout(node)
  assertFoliageLayout(node, current)
  if (
    !patch.points &&
    !patch.anchors &&
    (patch.fixture || patch.bulbSize || patch.cableRadius || patch.asset !== undefined)
  ) {
    const frame = changeFrameProduct(current, node, nodes)
    if (frame) Object.assign(node, frame)
  }
  if (
    current.railSeat &&
    !patch.points &&
    !patch.anchors &&
    (patch.fixture || patch.bulbSize || patch.cableRadius || patch.asset !== undefined)
  ) {
    const rail = refitRail(current, nodes, nodes, node)
    if (rail) Object.assign(node, rail)
  }
  if (
    current.boundary?.rim &&
    patch.cableRadius &&
    !patch.points &&
    !patch.anchors &&
    !patch.boundary &&
    node.cableRadius !== current.cableRadius
  ) {
    const refit = refitRimRadius(current, node.cableRadius)
    if (refit)
      Object.assign(node, refit, {
        anchors: refit.anchors.map((a) => captureLightAnchor(a, nodes)),
      })
  }
  if (
    node.quickMount === 'path' &&
    node.fixture === 'stake' &&
    node.boundary &&
    node.spacing !== current.spacing &&
    !patch.points &&
    !patch.anchors &&
    !patch.boundary &&
    !node.missingSupports?.length &&
    node.surfaceTargets.length === 1 &&
    node.points.length === 2 &&
    node.anchors.length === 2 &&
    node.boundary.side !== 'both'
  ) {
    // Only resize a row that still follows the automatic edge. Manual edits win.
    const owner = node.surfaceTargets[0]!
    if (nodes[owner as AnyNodeId]?.type === 'slab') {
      const [old] = stakePaths(nodes, owner, node.boundary, current.spacing)
      if (
        old?.points.every((p, i) => p.every((v, k) => Math.abs(v - node.points[i]![k]!) < 1e-5))
      ) {
        const [row] = stakePaths(nodes, owner, node.boundary, node.spacing)
        if (row)
          Object.assign(node, row, {
            anchors: row.anchors.map((a) => captureLightAnchor(a, nodes)),
          })
      }
    }
  }
  if (node.missingSupports?.length)
    node.missingSupports = node.missingSupports.filter(
      (i) => node.points[i] && !node.anchors.some((a) => a.index === i),
    )
  if (node.mode === 'scatter') node.cableVisible = false
  if (node.mode === 'path' && node.points.every((p) => p.every((v, i) => v === node.points[0]![i])))
    throw new Error('路径需要至少两个不同的位置。')
  return node
}
const patchSchema = LightSettings.partial().strict()
export function parseLightPatch(input: unknown): Partial<LightSettings> {
  const parsed = patchSchema.parse(input)
  // Zod applies inner defaults even inside partial(); updates must only carry supplied keys.
  const patch: Partial<LightSettings> = Object.fromEntries(
    Object.keys(input as object).map((key) => [key, parsed[key as keyof LightSettings]]),
  )
  // A whole-string sag edit must also reach spans that were previously adjusted individually.
  if ('sag' in patch && !('spanSag' in patch)) patch.spanSag = []
  return patch
}
export function commitLight(
  input: unknown,
  parentId: string,
  name?: string,
  second?: LightSettings | null,
  layer?: Layer,
) {
  const scene = useScene.getState()
  if (scene.readOnly) throw new Error('当前场景为只读。')
  if (!scene.nodes[parentId as AnyNodeId]) throw new Error('请先选择一个楼层。')
  const inputs = second
    ? [
        {
          ...(input as LightSettings),
          boundary: { ...(input as LightSettings).boundary, side: 'left' },
        },
        second,
      ]
    : [input]
  return commitLights(
    inputs.map((data) => ({ data, parentId, name })),
    layer,
  )[0]!
}

export function commitLights(
  rows: { data: unknown; parentId: string; name?: string }[],
  layer?: Layer,
  edits: { key: string; changes: Partial<LightSettings> }[] = [],
) {
  const scene = useScene.getState()
  if (scene.readOnly || (!rows.length && !edits.length)) throw Error('没有可安装的目标。')
  const nodes = rows.map(({ data, parentId, name }) => {
    if (!scene.nodes[parentId as AnyNodeId]) throw Error('找不到物品所在楼层。')
    const node = captureLightAttachments(createLightNode(data, parentId, name), scene.nodes)
    validateBlendRelations(node, scene.nodes)
    assertLightLayout(node)
    if (!layer) return node
    const linked = join(node, layer)
    // The group values were already applied to the draft. A difference now
    // is an explicit adjustment made while placing this individual run.
    return independent(linked, node)
  })
  const create = nodes.map((node) => ({
    node: node as unknown as AnyNode,
    parentId: node.parentId as AnyNodeId,
  }))
  if (!edits.length) scene.createNodes(create)
  else {
    const updated = edits.map(({ key, changes }) => {
      const { current, node } = checkLightChange(key, changes)
      if (locked(current)) throw Error('请先解锁灯串。')
      return independent(current, node)
    })
    scene.applyNodeChanges({
      create,
      update: updated.map((node) => ({
        id: node.id as AnyNodeId,
        data: node as unknown as Partial<AnyNode>,
      })),
    })
    if (!nodes.length) return updated
  }
  return nodes
}
export function checkLightChange(id: string, input: unknown) {
  return checkParsedLightChange(id, parseLightPatch(input))
}
function checkParsedLightChange(id: string, patch: Partial<LightSettings>) {
  const scene = useScene.getState()
  const current: unknown = scene.nodes[id as AnyNodeId]
  if (!isStringLight(current)) throw new Error('找不到这条灯串。')
  // Lighting and visibility leave supports and blend relations unchanged. Retain
  // the saved path verbatim, including older anchor key order, on these edits.
  if (isLightingOnly(patch) || !Object.keys(patch).length) {
    const node = { ...current, ...patch }
    return { current, node }
  }
  const resolved = current.blend ? resolveLightNode(current, liveLightContext()).node : current
  const node = captureLightAttachments(
    applyLightPatch(resolved, { ...patch }, scene.nodes),
    scene.nodes,
  )
  validateBlendRelations(node, scene.nodes)
  if (geometryKey(node) !== geometryKey(resolved)) assertLightLayout(node)
  return { current, node }
}

export function updateLights(
  ids: string[],
  input: unknown,
  visible?: boolean | ((light: StringLightNode) => boolean),
) {
  const scene = useScene.getState()
  if (scene.readOnly) throw new Error('当前场景为只读。')
  const patch = parseLightPatch(input)
  const changes = [...new Set(ids)].map((id) => {
    const { current, node } = checkParsedLightChange(id, patch)
    if (locked(current) && Object.keys(patch).length) throw Error('请先解锁灯串。')
    if (visible !== undefined) {
      node.visible = typeof visible === 'function' ? visible(current) : visible
      const group = node.metadata.lighting as object | undefined
      node.metadata = { ...node.metadata, lighting: { ...group, switchedOff: !node.visible } }
    }
    return {
      id: id as AnyNodeId,
      data: independent(
        current,
        node,
        isLightingOnly(patch) ? patch : undefined,
      ) as unknown as Partial<AnyNode>,
    }
  })
  if (changes.length) scene.updateNodes(changes)
}
export function changeLayouts(
  rows: readonly StringLightNode[],
  patch: (l: StringLightNode) => Partial<LightSettings>,
) {
  const scene = useScene.getState()
  if (scene.readOnly) throw Error('当前场景为只读。')
  const updates = rows
    .filter((l) => !locked(l))
    .map((l) => {
      const { node } = checkLightChange(l.id, patch(l))
      return { id: l.id as AnyNodeId, data: node as unknown as Partial<AnyNode> }
    })
  if (updates.length) scene.updateNodes(updates)
}
export function updateLight(id: string, input: unknown) {
  updateLights([id], input)
  return useScene.getState().nodes[id as AnyNodeId] as unknown as StringLightNode
}

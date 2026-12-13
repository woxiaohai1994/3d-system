import { type AnyNodeId, findLevelAncestorId, useScene } from '@pascal-app/core'
import { commitLight, updateLights } from './commands'
import { layoutOnHost, mountKind } from './quick-layout'
import { isStringLight, type StringLightNode } from './schema'

export const mountLabels = {
  column: '绕柱',
  door: '围门框',
  window: '围窗框',
  fence: '栅栏',
  bush: '灌木灯网',
}

export function installOnHost(id: string, taut = false) {
  const scene = useScene.getState()
  const nodes = scene.nodes
  if (scene.readOnly) throw new Error('当前场景为只读。')
  const host = nodes[id as AnyNodeId]
  const levelId = findLevelAncestorId(id as AnyNodeId, nodes)
  const kind = mountKind(host)
  if (!host || !levelId || !kind) throw new Error('请先选中楼层内的物件。')
  const existing = (Object.values(nodes) as unknown[]).find((n): n is StringLightNode => {
    if (!isStringLight(n) || n.parentId !== levelId) return false
    if (n.quickMount === kind && n.surfaceTargets.length === 1 && n.surfaceTargets[0] === id)
      return true
    // Early Maple Lane templates shipped column wraps without support ids.
    return (
      host.type === 'column' &&
      n.mode === 'wrap' &&
      ((n.metadata?.lighting ?? n.metadata?.maple) as { channel?: string })?.channel === 'column' &&
      Math.hypot(n.position[0] - host.position[0], n.position[2] - host.position[2]) < 0.005
    )
  })
  const bottom =
    kind === 'column' && host.type === 'column' && existing
      ? (existing.anchors[0]?.localPosition[1] ?? existing.position[1] - host.position[1])
      : 0
  const layout = layoutOnHost(nodes, id, taut, bottom, undefined, existing)
  if (!existing)
    return commitLight(
      layout,
      levelId,
      (host.name || mountLabels[kind]) + ' · ' + mountLabels[kind],
    )
  if (kind !== 'fence' && kind !== 'column' && existing.quickMount) {
    if (!existing.visible) updateLights([existing.id], {}, true)
    return useScene.getState().nodes[existing.id as AnyNodeId] as unknown as StringLightNode
  }
  const { points, anchors, position, mode, curve, sag, surfaceTargets, quickMount } = layout
  updateLights(
    [existing.id],
    {
      points,
      anchors,
      position,
      mode,
      curve,
      sag,
      surfaceTargets,
      quickMount,
      cableJitter: 0,
    },
    true,
  )
  return useScene.getState().nodes[existing.id as AnyNodeId] as unknown as StringLightNode
}

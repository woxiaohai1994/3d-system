import type { AnyNode, AnyNodeId } from '@pascal-app/core'
import { isStringLight, type StringLightNode } from './schema'
export const channels = {
  eave: '屋檐 C9',
  porch: '门廊 S14',
  path: '地插 C9',
  column: '柱灯',
  tree: '树灯',
  fence: '围栏',
  door: '门框',
  window: '窗框',
  bush: '灌木灯网',
  crown: '树冠挂灯',
  curtain: '窗帘灯',
  stair: '楼梯灯',
  gazebo: '凉亭灯',
  holiday: '节日饰灯',
  yard: '庭院 S14',
  custom: '自己布置',
}
export type Channel = keyof typeof channels

export function buildingFor(nodes: Record<string, AnyNode>, id?: string | null) {
  let n = id ? nodes[id] : undefined
  for (let i = 0; n && i < 128; i++) {
    if (n.type === 'building') return n
    n = n.parentId ? nodes[n.parentId] : undefined
  }
}
export function groupsFor(nodes: Record<AnyNodeId, AnyNode>, buildingId?: string | null) {
  const groups = new Map<Channel, StringLightNode[]>()
  for (const raw of Object.values(nodes) as unknown[]) {
    if (!isStringLight(raw)) continue
    const building = buildingFor(nodes, raw.parentId)
    if (!building || building.id !== buildingId) continue
    const active = building.metadata.variant as { shape?: string; festival?: number } | undefined
    const mark = (raw.metadata.lighting ?? raw.metadata.maple) as
      | { shape?: string; festival?: number; channel?: Channel }
      | undefined
    if (
      active &&
      ((mark?.shape && mark.shape !== active.shape) ||
        (mark?.festival != null && mark.festival !== active.festival))
    )
      continue
    const channel = mark?.channel ?? raw.quickMount ?? 'custom'
    if (!groups.has(channel)) groups.set(channel, [])
    groups.get(channel)!.push(raw)
  }
  return groups
}

export function linkedGroups(node?: AnyNode): Channel[] {
  const keys = node?.metadata?.lightGroups
  return Array.isArray(keys)
    ? keys.filter((k): k is Channel => typeof k === 'string' && Object.hasOwn(channels, k))
    : []
}

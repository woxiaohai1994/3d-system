import { type AnyNodeId, useScene } from '@pascal-app/core'
import { clearPathSettings } from './drafting'
import { readLightZones, zoneAccepts, zoneLayout } from './light-zones'
import { bulbLook } from './quick-layout'
import { parseLightSettings } from './schema'
import { useLightDraft } from './store'

// Re-read the current host, including its transform, instead of retaining a mesh or a screen hit.
export function previewZone(hostId: string, zoneId: string) {
  const { nodes } = useScene.getState()
  const zone = readLightZones(nodes[hostId as AnyNodeId]).find((z) => z.id === zoneId)
  if (!zone) throw new Error('该布灯区域已经改变，请重新选择物品。')
  const product = clearPathSettings(useLightDraft.getState().settings)
  if (!zoneAccepts(zone, product.fixture) || (zone.rule==='scatter' && product.bulbHead==='s14')) {
    const fixture = zone.rule === 'clip' || zone.rule === 'stake' ? zone.rule : 'strand'
    Object.assign(product, bulbLook(fixture === 'strand' ? 'mini' : 'c9', fixture === 'stake'), {
      fixture,
      spacing: fixture === 'strand' ? 0.1 : fixture === 'stake' ? 0.32 : 0.28,
    })
  }
  const settings = parseLightSettings({
    ...product,
    ...zoneLayout(nodes, hostId, zone),
    ...(zone.rule === 'clip' && { clipMount: 'edge' }),
  })
  useLightDraft.setState({
    automatic: hostId,
    settings,
    points: settings.points,
    anchors: settings.anchors,
    extra: null,
    error: '',
    issue: '',
    feedback: null,
  })
}

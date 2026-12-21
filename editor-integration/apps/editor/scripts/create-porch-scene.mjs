// Run with Bun against a running editor. A POST without an id always creates a new project.
import { capturePointAttachment } from '@pascal-app/core'
import {
  BuildingNode,
  ItemNode,
  LevelNode,
  SceneCameraNode,
  SiteNode,
} from '@pascal-app/core/schema'
import { bulbLook } from '@xiaohai/pascal-string-lights/layout'
import { PLUGIN_ID, StringLightNode } from '@xiaohai/pascal-string-lights/schema'
import kit from '../public/backlot/porchlab/manifest.json'

export function porchScene() {
  const site = SiteNode.parse({
    name: '双宅试灯',
    polygon: {
      type: 'polygon',
      points: [
        [-18, -11],
        [18, -11],
        [18, 11],
        [-18, 11],
      ],
    },
  })
  const nodes = { [site.id]: site }
  const graph = {
    nodes,
    rootNodeIds: [site.id],
    installedPlugins: [PLUGIN_ID],
    materials: {},
    collections: {},
  }
  function child(parent, node) {
    node.parentId = parent.id
    parent.children.push(node.id)
    nodes[node.id] = node
    return node
  }
  const add = (a, b) => a.map((v, i) => v + b[i])
  const role = { A: '浅色山墙住宅', B: '蓝色双山墙住宅', wood: '木梁门廊' }
  const labels = {
    'Eave.Gable': ['门廊前沿', 'porch'],
    'Eave.Wreath': ['门廊花环', 'wreath'],
    'Posts.Garland': ['门廊左柱', 'column'],
    'Posts.Garland.2': ['门廊右柱', 'column'],
    'Path.L': ['左侧步道', 'path'],
    'Path.R': ['右侧步道', 'path'],
    'Garden.Pine': ['左侧小松树', 'tree'],
    'Garden.Pine.2': ['右侧小松树', 'tree'],
  }
  function install(level, home, key, position) {
    const piece = kit[key]
    const host = child(
      level,
      ItemNode.parse({
        position,
        name: home + ' · ' + role[key],
        asset: {
          id: 'porchlab-' + key,
          name: role[key],
          category: 'architecture',
          src: '/backlot/porchlab/' + piece.file,
          thumbnail: '/backlot/porchlab/' + key + '.jpg',
          dimensions: piece.size,
        },
      }),
    )
    const groups = new Set()
    let primary
    for (const [i, run] of piece.strands.entries()) {
      const [label, channel] = labels[run.name] ?? ['屋檐 ' + (i + 1), 'eave']
      groups.add(channel)
      const closed = run.points[0].every((v, j) => v === run.points.at(-1)[j])
      const local = closed ? run.points.slice(0, -1) : run.points
      const points = local.map((p) => add(position, p))
      const anchors = local.map((localPosition, index) => ({
        index,
        nodeId: host.id,
        localPosition,
        referencePosition: points[index],
        attachment: capturePointAttachment(host, localPosition, nodes),
      }))
      const clip = run.kind === 'c9' && channel !== 'path'
      const light = child(
        level,
        StringLightNode.parse({
          ...bulbLook(run.kind, run.direction[1] > 0),
          name: home + ' · ' + label,
          metadata: { lighting: { channel } },
          anchors,
          points,
          closed,
          curve: 'straight',
          sag: 0,
          spacing: run.spacing,
          distribution: 'count',
          count: run.count,
          fixture: clip ? 'clip' : channel === 'path' ? 'stake' : 'strand',
          clipAngle: (Math.atan2(run.direction[2], run.direction[1]) * 180) / Math.PI,
          stakeDepth: 0.17,
          cableRadius: run.kind === 'c9' ? 0.003 : 0.0018,
          brightness: 1.6,
          colors: ['#ffda93'],
        }),
      )
      if (channel === 'porch') primary = light.id
    }
    host.metadata.lightGroups = [...groups]
    return primary
  }

  function shot(name, x, y, z, distance, lightTargetId) {
    child(
      site,
      SceneCameraNode.parse({
        name,
        visible: false,
        metadata: { lightPreview: true, lightTargetId },
        orthographicHeight: distance > 10 ? 21 : 2.52,
        position: [x, y, z],
        orbitDistance: distance,
        focusDistance: distance,
        verticalFov: 34,
      }),
    )
  }
  for (const [key, x] of [
    ['A', -8.6],
    ['B', 8.6],
  ]) {
    const building = child(
      site,
      BuildingNode.parse({ name: key + ' · ' + role[key], position: [x, 0, 0] }),
    )
    const level = child(building, LevelNode.parse({ level: 0, height: 2.5, name: key + ' 宅' }))
    const socket = kit[key].center.map((v) => -v)
    const primary = install(level, key, 'wood', add(socket, kit.wood.center))
    install(level, key, key, [0, 0, 0])
    shot(key + ' 门廊', x + socket[0], socket[1] + 2.22, socket[2] + 4.9, 3.35, primary)
  }
  shot('全景', 0, 4.6, 37, 37)
  return graph
}

if (import.meta.main) {
  const graph = porchScene()
  const origin = new URL(process.argv[2] ?? 'http://127.0.0.1:3002').origin
  const response = await fetch(origin + '/api/scenes', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', origin },
    body: JSON.stringify({ name: '双宅试灯 · 共用木梁门廊', graph }),
  })
  if (!response.ok) throw Error(await response.text())
  const { id } = await response.json()
  console.log(origin + '/scene/' + id)
}

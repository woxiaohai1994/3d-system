import { expect, test } from 'bun:test'
import { apiGraphSchema } from '../lib/graph-schema'
import { porchScene } from './create-porch-scene.mjs'

test('prefab uses one porch resource, instance-local lamp paths and independent review targets', async () => {
  const graph = porchScene()
  expect(apiGraphSchema.safeParse(graph).success).toBe(true)
  const { nodes } = graph
  const all = Object.values(nodes)
  const views = all.filter((n) => n.metadata.lightTargetId)
  expect(views).toHaveLength(2)
  const [a, b] = views.map((c) => nodes[c.metadata.lightTargetId])
  expect(a.id).not.toBe(b.id)
  expect(a.parentId).not.toBe(b.parentId)
  const hosts = [a, b].map((l) => nodes[l.anchors[0].nodeId])
  expect(hosts[0].asset).toEqual(hosts[1].asset)
  expect(hosts[0].id).not.toBe(hosts[1].id)
  expect(a.anchors.map((p) => p.localPosition)).toEqual(b.anchors.map((p) => p.localPosition))
  for (const host of hosts) {
    const own = all.filter((n) => n.anchors?.some((p) => p.nodeId === host.id))
    expect(own).toHaveLength(4)
    for (const light of own) expect(light.parentId).toBe(host.parentId)
  }
  for (const row of all.filter((n) => n.type === 'item')) {
    const file = Bun.file(import.meta.dir + '/../public' + row.asset.src)
    expect(await file.slice(0, 4).text()).toBe('glTF')
  }
})

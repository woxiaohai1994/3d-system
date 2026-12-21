import { expect, test } from 'bun:test'
import { LevelNode } from '@pascal-app/core'
import { RoofNode, RoofSegmentNode } from '@pascal-app/core/schema'
import { createSurfaceProximityQuery, generateRoofSegmentGeometry } from '@pascal-app/viewer'
import { DoubleSide, Line3, Matrix4, Mesh, MeshBasicMaterial } from 'three'
import { defaultBoundary, roofOutline } from './boundary-layout'
import { missingEaves } from './eaves'
import { lampCollisionBounds } from './geometry'
import { roofIslands, roofRuns } from './roof-perimeter'
import { LightSettings } from './schema'
import { visitLightEnvelope } from './surface-clearance'

const level = LevelNode.parse({ level: 0 })
const roof = RoofNode.parse({ parentId: level.id, position: [0, 2.5, 0] })
function scene(roofType: string) {
  const seg = RoofSegmentNode.parse({
    parentId: roof.id,
    width: 6,
    depth: 4,
    roofType,
    pitch: 40,
    wallHeight: 0.5,
    wallThickness: 0.1,
    deckThickness: 0.1,
    shingleThickness: 0.05,
    overhang: 0.3,
    trim: { frontLeftX: 1.28, frontLeftZ: 0.72, backRightX: 0.96, backRightZ: 1.42 },
  })
  const nodes = { [seg.id]: seg, [roof.id]: { ...roof, children: [seg.id] }, [level.id]: level }
  return { seg, nodes }
}

for (const type of ['flat', 'gable', 'hip', 'shed'])
  test(type + ' cuts use the visible lip, including each corner and the rising rake', () => {
    const { nodes, seg } = scene(type)
    const runs = roofRuns(nodes, seg.id)
    expect(runs).toHaveLength(6)
    expect(runs.filter((e) => Math.abs(e.normal[0] * e.normal[1]) > 0.01)).toHaveLength(2)
    const outline = roofOutline(nodes, roof.id, defaultBoundary)
    expect(outline.path.points).toHaveLength(type === 'gable' ? 8 : 6)
    const fills = missingEaves(nodes, level.id, [], 4)
    expect(fills).toHaveLength(6)
    for (const lamp of fills)
      expect(lamp.points).toEqual(roofOutline(nodes, roof.id, lamp.boundary!).path.points)
    const mat = new MeshBasicMaterial({ side: DoubleSide })
    const mesh = new Mesh(generateRoofSegmentGeometry(seg, nodes), mat)
    mesh.position.fromArray(roof.position)
    mesh.updateMatrixWorld(true)
    const targets = [{ id: seg.id, object: mesh }]
    const proximity = createSurfaceProximityQuery()
    try {
      for (const clipMount of ['edge', 'plate']) {
        const lamp = LightSettings.parse({
          ...outline.path,
          quickMount: 'eave',
          curve: 'straight',
          fixture: 'clip',
          clipMount,
          clipAngle: 0,
          bulbHead: 'c9',
          bulbSize: 0.045,
          spacing: 0.28,
        })
        const intrusions: number[] = []
        const layout = visitLightEnvelope(
          lamp,
          new Matrix4(),
          lampCollisionBounds(lamp),
          (a, b, r) => {
            const h = proximity(new Line3(a, b), r + 0.001, targets)
            if (h && h.distance < r + 0.000999) intrusions.push(r + 0.001 - h.distance)
          },
          nodes,
        )
        expect(intrusions).toEqual([])
        expect(layout.bulbs.length).toBeGreaterThan(40)
        expect(layout.bulbs.every((b) => b.clip?.support === clipMount && !b.clip.issue)).toBe(true)
        expect(layout.runs).toHaveLength(1)
        if (clipMount === 'plate') expect(layout.skippedClips).toBe(0)
        else if (type === 'gable') expect(layout.skippedClips).toBeGreaterThan(0)
        for (const b of layout.bulbs) {
          for (const i of clipMount === 'plate' ? [1, 3] : [0, 2]) {
            const part = b.clip!.parts[i]!
            expect(proximity(new Line3(part.a, part.b), part.radius + 0.002, targets)).toBeTruthy()
          }
        }
      }
    } finally {
      mesh.geometry.dispose()
      mat.dispose()
    }
  })

test('detached islands remain separate and each is filled only once', () => {
  const { seg, nodes } = scene('flat')
  const detached = RoofSegmentNode.parse({ ...seg, id: undefined, position: [11, 0, 0] })
  nodes[roof.id] = { ...roof, children: [seg.id, detached.id] }
  nodes[detached.id] = detached
  expect(roofRuns(nodes, detached.id).every((r) => r.host.s === detached)).toBe(true)
  expect(missingEaves(nodes, level.id, [], 4)).toHaveLength(12)
})

test('a high inset roof and the larger one below have independently selectable perimeters', () => {
  const { seg, nodes } = scene('flat')
  const top = RoofSegmentNode.parse({
    ...seg,
    id: undefined,
    trim: undefined,
    width: 2,
    depth: 1,
    position: [0, 3, 0],
  })
  nodes[roof.id] = { ...roof, children: [seg.id, top.id] }
  nodes[top.id] = top
  const groups = roofIslands(nodes, roof.id)
  expect(groups.map((i) => i.ids)).toEqual([[seg.id], [top.id]])
  expect(roofRuns(nodes, top.id).every((r) => r.host.s === top)).toBe(true)
  expect(missingEaves(nodes, level.id, [], 4)).toHaveLength(10)
  expect(missingEaves(nodes, level.id, [top.id], 4)).toHaveLength(4)
  nodes[top.id] = { ...top, position: [0, 0, 0] }
  expect(roofIslands(nodes, roof.id)).toHaveLength(1)
  expect(missingEaves(nodes, level.id, [], 4)).toHaveLength(6)
})

test('contact chains join through a middle roof only while its actual shell touches both', () => {
  const { seg, nodes } = scene('flat')
  const right = RoofSegmentNode.parse({ ...seg, id: undefined, position: [10, 0, 0] })
  const bridge = RoofSegmentNode.parse({ ...seg, id: undefined, position: [5, 0.48, 0] })
  nodes[roof.id] = { ...roof, children: [seg.id, right.id, bridge.id] }
  nodes[right.id] = right
  nodes[bridge.id] = bridge
  expect(roofIslands(nodes, roof.id)).toHaveLength(1)
  nodes[bridge.id] = { ...bridge, position: [5, 0.7, 0] }
  expect(roofIslands(nodes, roof.id)).toHaveLength(3)
})

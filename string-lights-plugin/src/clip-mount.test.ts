import { expect, test } from 'bun:test'
import {
  type AnyNodeDefinition,
  createBoxBlockTopology,
  LevelNode,
  nodeRegistry,
  registerNode,
  sampleBezierSpan,
  segmentIntersectsVolume,
  useScene,
  WallNode,
} from '@pascal-app/core'
import { RoofNode, RoofSegmentNode } from '@pascal-app/core/schema'
import { blockDefinition } from '@pascal-app/nodes'
import { createSurfaceProximityQuery, generateRoofSegmentGeometry } from '@pascal-app/viewer'
import {
  BoxGeometry,
  DoubleSide,
  InstancedMesh,
  Line3,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  Vector3,
} from 'three'
import { defaultBoundary, roofEdge, wallTop } from './boundary-layout'
import { appendLightPoint, extendGuide } from './drafting'
import { buildLightGeometry, lampCollisionBounds } from './geometry'
import { clipInspectionPose } from './install-view'
import { makeLayout } from './layout'
import { pathHandles } from './light-path'
import { LightSettings } from './schema'
import { useLightDraft } from './store'
import { visitLightEnvelope } from './surface-clearance'

const level = LevelNode.parse({ level: 0 })
const product = {
  fixture: 'clip',
  bulbHead: 'c9',
  bulbSize: 0.045,
  spacing: 0.28,
  curve: 'straight',
}
function roofScene(roofType: RoofSegmentNode['roofType'], pitch: number) {
  const roof = RoofNode.parse({ parentId: level.id, position: [2, 2.5, -3], rotation: 0.32 })
  const seg = RoofSegmentNode.parse({
    parentId: roof.id,
    roofType,
    width: 6,
    depth: 4,
    wallHeight: 0.5,
    pitch,
    wallThickness: 0.1,
    deckThickness: 0.1,
    overhang: 0.3,
    shingleThickness: 0.05,
  })
  const nodes = { [level.id]: level, [roof.id]: roof, [seg.id]: seg }
  const settings = LightSettings.parse({
    ...product,
    quickMount: 'eave',
    ...roofEdge(nodes, seg.id, defaultBoundary),
  })
  return { nodes, settings, seg, roof }
}

for (const roofType of ['flat', 'gable', 'hip', 'shed'] as const) {
  for (const pitch of roofType === 'flat' ? [0] : [18, 40, 60]) {
    test(
      'C9 contacts each rotated ' +
        roofType +
        ' face at ' +
        pitch +
        ' degrees without entering the roof',
      () => {
        const { nodes, settings, seg, roof } = roofScene(roofType, pitch)
        const mesh = new Mesh(
          generateRoofSegmentGeometry(seg, nodes),
          new MeshBasicMaterial({ side: DoubleSide }),
        )
        mesh.position.fromArray(roof.position)
        mesh.rotation.y = roof.rotation
        mesh.updateMatrixWorld(true)
        const targets = [{ id: seg.id, object: mesh }]
        const prox = createSurfaceProximityQuery()
        const bounds = lampCollisionBounds(settings)
        for (const clipMount of ['edge', 'plate'] as const) {
          for (const clipAngle of [0, 45, 90, 145, 180]) {
            const layout = visitLightEnvelope(
              { ...settings, clipAngle, clipMount },
              new Matrix4(),
              bounds,
              (a, b, r) => {
                const hit = prox(new Line3(a, b), r + 0.001, targets)
                if (hit) expect(hit.distance - r).toBeGreaterThanOrEqual(0.000999)
              },
              nodes,
            )
            expect(layout.bulbs.length).toBeGreaterThan(75)
            expect(layout.bulbs.every((l) => l.clip?.support === clipMount && !l.clip.issue)).toBe(
              true,
            )
            if (clipAngle === 0)
              for (const { clip } of layout.bulbs) {
                // Both padded fingertips or both ends of the fixed plate must
                // lie within 2 mm of real triangles, including the corners.
                for (const index of clipMount === 'edge' ? [0, 2] : [1, 3]) {
                  const { a, b, radius } = clip!.parts[index]!
                  const hit = prox(new Line3(a, b), radius + 0.002, targets)
                  expect(hit).not.toBeNull()
                }
              }
          }
        }
        mesh.geometry.dispose()
        mesh.material.dispose()
      },
    )
  }
}

test('the plate, inspection target and pin stay put while the whole head pivots', () => {
  const wall = WallNode.parse({
    parentId: level.id,
    start: [-3, 0],
    end: [3, 0],
    height: 3,
    thickness: 0.2,
  })
  const nodes = { [level.id]: level, [wall.id]: wall }
  const n = LightSettings.parse({
    ...product,
    quickMount: 'wall',
    ...wallTop(nodes, wall, defaultBoundary),
    clipAngle: 0,
    cableVisible: false,
  })
  const down = { ...n, clipAngle: 180 }
  const up = makeLayout(n, nodes).bulbs
  const turned = makeLayout(down, nodes).bulbs
  expect(up.length).toBeGreaterThan(10)
  expect(turned.map((b) => b.clip?.parts.slice(0, -1))).toEqual(
    up.map((b) => b.clip?.parts.slice(0, -1)),
  )
  expect(turned.every((b) => b.axis![1] === -1 && !b.clip?.issue)).toBe(true)
  expect(up.every((b) => b.clip?.support === 'plate' && b.axis![1] === 1)).toBe(true)
  expect(
    makeLayout({ ...n, clipAngle: -90 }, nodes).bulbs.every((b) => b.clip?.issue === 'travel'),
  ).toBe(true)
  const before = useScene.getState().nodes
  try {
    useScene.setState({ nodes })
    expect(clipInspectionPose(n)).toEqual(clipInspectionPose(down))
    const built = buildLightGeometry(n)
    const instances = built.group.children.filter(
      (c) => c.name.startsWith('clip-') && c instanceof InstancedMesh,
    ) as InstancedMesh[]
    expect(instances.length).toBe(2)
    expect(instances.reduce((s, m) => s + m.count, 0)).toBe(
      up.reduce((s, l) => s + l.clip!.parts.length, 0),
    )
    built.dispose()
  } finally {
    useScene.setState({ nodes: before })
  }
})

test('a foreign solid touching only the hidden-wire clamp hits its native obstacle envelope', () => {
  const { settings, nodes } = roofScene('gable', 40)
  const n = { ...settings, cableVisible: false, angleJitter: 0.76, clipAngle: 0 }
  const built = makeLayout(n, nodes)
  expect(built.bulbs.some((l) => l.axis![1] < 0.99)).toBe(true)
  expect(built.bulbs.every((l) => !l.clip?.issue)).toBe(true)
  expect(makeLayout(n, nodes).bulbs.map((l) => l.axis)).toEqual(built.bulbs.map((l) => l.axis))
  const bridge = built.bulbs[3]!.clip!.parts[4]!
  const box = new Mesh(new BoxGeometry(0.01, 0.01, 0.01), new MeshBasicMaterial())
  box.position.lerpVectors(bridge.a, bridge.b, 0.5)
  box.updateMatrixWorld(true)
  const query = createSurfaceProximityQuery()
  let contacts = 0
  visitLightEnvelope(
    n,
    new Matrix4(),
    lampCollisionBounds(n),
    (a, b, radius) => {
      if (query(new Line3(a, b), radius, [{ id: 'box', object: box }])) contacts++
    },
    nodes,
  )
  expect(contacts).toBeGreaterThan(0)
  box.geometry.dispose()
  box.material.dispose()
})

test('a cross-object span carries its own pivot without fabricating a wall attachment', () => {
  const n = LightSettings.parse({
    ...product,
    points: [
      [0, 2, 0],
      [1, 2, 1],
    ],
  })
  const b = makeLayout(n).bulbs[0]!
  expect(b.clip?.support).toBe('wire')
  expect(b.clip?.issue).toBeUndefined()
  expect(new Vector3(...b.mount).distanceTo(new Vector3(...b.position))).toBeCloseTo(0.012)
  expect(makeLayout({ ...n, fixture: 'strand' }).bulbs[0]!.clip).toBeUndefined()
})

test('turning an attached roof moves the entire clip frame with it, including the inspection side', () => {
  const { nodes, settings, roof } = roofScene('gable', 40)
  settings.clipAngle = 90
  const before = makeLayout(settings, nodes)
  const around = new Vector3(0, 1, 0)
  const origin = new Vector3(...roof.position)
  const angle = Math.PI / 2
  const points = settings.points.map((p) =>
    new Vector3(...p).sub(origin).applyAxisAngle(around, angle).add(origin).toArray(),
  )
  const after = makeLayout(
    { ...settings, points },
    { ...nodes, [roof.id]: { ...roof, rotation: roof.rotation + angle } },
  )
  expect(after.bulbs.length).toBe(before.bulbs.length)
  for (const [i, l] of after.bulbs.entries()) {
    const prior = before.bulbs[i]!
    const out = new Vector3(...prior.clip!.away).applyAxisAngle(around, angle)
    expect(l.clip?.support).toBe('edge')
    expect(new Vector3(...l.clip!.away).distanceTo(out)).toBeLessThan(1e-8)
    expect(new Vector3(...l.axis!).distanceTo(out)).toBeLessThan(1e-8)
  }
})

test('continuing an automatic eave through core Bézier preserves clips and releases only the unsupported span', () => {
  const { nodes, settings, seg } = roofScene('gable', 40)
  const initial = useLightDraft.getState()
  const path = roofEdge(nodes, seg.id, { ...defaultBoundary, range: 'edge' })
  const original = { ...settings, ...path }
  try {
    useLightDraft.setState({
      points: path.points,
      anchors: path.anchors,
      settings: original,
      automatic: seg.id,
      extra: null,
    })
    extendGuide()
    const [x, y, z] = path.points.at(-1)!
    appendLightPoint([x + 1, y - 0.8, z + 1], path.anchors, [0.25, -0.15, 0.12])
    const { settings: s, points, anchors } = useLightDraft.getState()
    const n = { ...s, points, anchors }
    const result = makeLayout(n, nodes)
    expect(n.clipMount).toBe('edge')
    expect(n.curve).toBe('bezier')
    expect(result.bulbs[0]!.clip?.support).toBe('edge')
    expect(result.bulbs.at(-1)!.clip?.support).toBe('wire')
    const steps = (result.cable.length - 1) / 2
    const samples = sampleBezierSpan(points[1]!, points[2]!, pathHandles(n, 1), steps)
    expect(result.cable.slice(steps)).toEqual(samples)
    expect(result.cable).toEqual(
      makeLayout({ ...n, clipAngle: 150, clipMount: 'plate' }, nodes).cable,
    )
  } finally {
    useLightDraft.setState(initial)
  }
})

test('C9 wall plates clear a registered trim volume without moving the lamp or the wire', () => {
  const restore = nodeRegistry._snapshot()
  try {
    if (!nodeRegistry.get('block')) registerNode(blockDefinition as unknown as AnyNodeDefinition)
    const p = [
      [0, 0],
      [6, 0],
      [6, 4],
      [0, 4],
    ]
    const walls = p.map((start, i) =>
      WallNode.parse({
        parentId: level.id,
        start,
        end: p[(i + 1) % 4],
        thickness: 0.18,
        height: 3,
      }),
    )
    const nodes = { [level.id]: level, ...Object.fromEntries(walls.map((w) => [w.id, w])) }
    const n = LightSettings.parse({
      ...product,
      quickMount: 'wall',
      ...wallTop(nodes, walls[0]!, {
        ...defaultBoundary,
        distance: 0.16,
        range: 'edge',
        exterior: true,
      }),
    })
    const initial = makeLayout(n, nodes)
    const i = Math.floor(initial.bulbs.length / 2)
    const bulb = initial.bulbs[i]!
    const trim = blockDefinition.schema.parse({
      parentId: level.id,
      position: [bulb.mount[0], 0, -0.11],
      topology: createBoxBlockTopology(0.19, 3.1, 0.105),
    })
    const box = {
      position: trim.position,
      rotation: [0, 0, 0] as [number, number, number],
      dimensions: [0.19, 3.1, 0.105] as [number, number, number],
    }
    const hits = (lamp: typeof bulb) =>
      lamp.clip!.parts.some((part) =>
        segmentIntersectsVolume(
          { from: part.a.toArray(), to: part.b.toArray(), radius: part.radius },
          box,
        ),
      )
    expect(hits(bulb)).toBe(true)
    const next = makeLayout(n, { ...nodes, [trim.id]: trim })
    expect(next.cable).toEqual(initial.cable)
    expect(next.bulbs.map((b) => b.mount)).toEqual(initial.bulbs.map((b) => b.mount))
    expect(hits(next.bulbs[i]!)).toBe(false)
    expect(next.bulbs[i]!.clip?.support).toBe('plate')
    expect(next.bulbs[i]!.clip?.issue).toBeUndefined()
  } finally {
    restore()
  }
})

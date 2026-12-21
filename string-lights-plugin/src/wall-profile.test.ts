import { expect, test } from 'bun:test'
import { createRoofSurfaceProximityQuery } from '@pascal-app/viewer'
import { Vector3, Line3 } from 'three'
import { levelRoofSurfaces, WindowNode, LevelNode, WallNode, type AnyNode } from '@pascal-app/core'
import { RoofNode, RoofSegmentNode } from '@pascal-app/core/schema'
import { wallTop } from './boundary-layout'
import { changeElevation } from './elevation'
import { makeLayout } from './layout'
import { emptyLayoutHint } from './layout-hint'
import { initialBoundary, wallAdjustments, wallCoverage } from './quick-install'
import { StringLightNode } from './schema'

function porch(height: number) {
  const level = LevelNode.parse({ level: 0 })
  const wall = WallNode.parse({
    parentId: level.id,
    start: [-5.3, 0.34],
    end: [5.3, 0.34],
    height,
    thickness: 0.18,
    frontSide: 'exterior',
    backSide: 'interior',
  })
  const roof = RoofNode.parse({ parentId: level.id, position: [0, height - 0.41, 1.12] })
  const segment = RoofSegmentNode.parse({
    parentId: roof.id,
    rotation: Math.PI / 2,
    roofType: 'hip',
    width: 2.12,
    depth: 10.16,
    wallHeight: 0.16,
    pitch: 11,
    wallThickness: 0.1,
    deckThickness: 0.1,
    overhang: 0.33,
    shingleThickness: 0.05,
  })
  const nodes: Record<string, AnyNode> = {
    [level.id]: { ...level, children: [wall.id, roof.id] },
    [wall.id]: wall,
    [roof.id]: { ...roof, children: [segment.id] },
    [segment.id]: segment,
  }
  const light = StringLightNode.parse({
    parentId: level.id,
    quickMount: 'wall',
    curve: 'straight',
    fixture: 'clip',
    bulbHead: 'c9',
    bulbSize: 0.045,
    clipAngle: 90,
    spacing: 0.28,
    cableRadius: 0.004,
    ...wallTop(nodes, wall, { ...initialBoundary('wall', 0), range: 'edge', exterior: true }),
  })
  return { nodes, wall, light }
}

for (const height of [3.1, 3.7])
  test('porch cover hides the wire between roof skins at height ' + height, () => {
    const { nodes, wall, light } = porch(height)
    const hidden = { ...light, ...changeElevation(light, [0, 1], height - 0.14) }
    // No triangle intersects the centre of the wire inside the decking.
    const p = new Vector3(0, height - 0.14, 0.43)
    const probe = createRoofSurfaceProximityQuery(levelRoofSurfaces(hidden.parentId, nodes), nodes)
    expect(probe(new Line3(p, p), 0.006)).toBeFalsy()
    for (const dy of [-0.15, 0.15])
      expect(probe(new Line3(p, p.clone().setY(p.y + dy)), 0.001)).toBeTruthy()
    const layout = makeLayout(hidden, nodes)
    expect(layout.bulbs).toHaveLength(0)
    expect(emptyLayoutHint(hidden, layout)?.message).toContain('自动避让')
    const base = structuredClone(light)
    const fit = [...wallAdjustments(nodes, wall.id, light)].find(
      ({ settings }) => makeLayout(settings, nodes).bulbs.length >= 34,
    )
    expect(fit).toBeDefined()
    expect(fit!.settings.points[0]![1]).toBeLessThan(height - 0.18)
    expect(fit!.settings.points[0]![1]).toBeGreaterThan(height - 0.39)
    expect(fit!.settings.boundary?.distance).toBe(0)
    expect(fit!.settings.points.map(([x, , z]) => [x, z])).toEqual(
      light.points.map(([x, , z]) => [x, z]),
    )
    expect(light).toEqual(base)
  })

for (const fixture of ['icicle', 'curtain'] as const)
  test(fixture + ' keeps the connected part over the opening', () => {
    const { nodes, wall, light } = porch(3.1)
    const window = WindowNode.parse({
      wallId: wall.id,
      parentId: wall.id,
      width: 2.2,
      height: 1.6,
      position: [5.3, 1.64, 0],
      frameDepth: 0.22,
    })
    nodes[window.id] = window
    nodes[wall.id] = { ...wall, children: [window.id] }
    const n = StringLightNode.parse({
      ...light,
      fixture,
      bulbHead: 'mini',
      bulbSize: 0.012,
      cableRadius: 0.0018,
      spacing: 0.1,
      dropSpacing: 0.15,
      dropLength: 1.5,
      hemStyle: 'even',
      ...changeElevation(light, [0, 1], 2.8),
    })
    const l = makeLayout(n, nodes)
    expect(l.shortenedColumns).toBeGreaterThan(5)
    const above = l.bulbs.filter((b) => Math.abs(b.position[0]) < 0.9)
    expect(above.length).toBeGreaterThan(8)
    expect(above.every((b) => b.position[1] > 2.44)).toBe(true)
    expect(l.bulbs.some((b) => b.position[1] < 2)).toBe(true)
    expect(wallCoverage(l)).toBeGreaterThan(l.bulbs.length / l.requested)
    expect(n.dropLength).toBe(1.5)
  })

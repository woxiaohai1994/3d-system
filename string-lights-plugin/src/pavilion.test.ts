import { expect, test } from 'bun:test'
import { LevelNode, WallNode, sceneRegistry, useScene } from '@pascal-app/core'
import { BoxGeometry, Group, Mesh, MeshBasicMaterial, Vector3 } from 'three'
import { defaultBoundary } from './boundary-layout'
import { pavilionEdge } from './pavilion'
import { mountKind } from './quick-layout'

test('gazebo routes use native surfaces in a rotated frame and reverse about the same first beam', () => {
  const level = LevelNode.parse({ level: 0 })
  const fixture = WallNode.parse({ parentId: level.id, start: [0, 0], end: [4, 0] })
  const prev = useScene.getState()
  const group = new Group(),
    mesh = new Mesh(new BoxGeometry(4, 2, 3), new MeshBasicMaterial())
  group.position.set(2, 1, 4)
  group.rotation.y = 0.5
  mesh.position.set(3, 1, -4)
  mesh.rotation.y = -0.35
  group.add(mesh)
  sceneRegistry.nodes.set(level.id, group)
  sceneRegistry.nodes.set(fixture.id, mesh)
  const asset = 'season-modern-cabana'
  try {
    useScene.setState({ nodes: { [level.id]: level, [fixture.id]: fixture } })
    const config = { ...defaultBoundary, range: 'edge' as const, distance: 0.1, spans: 2 }
    const beam = pavilionEdge(fixture.id, level.id, asset, config)
    const mirror = pavilionEdge(fixture.id, level.id, asset, { ...config, reverse: true })
    expect(beam.closed).toBe(false)
    expect(beam.points.length).toBe(3)
    expect(beam.anchors[0]!.localPosition[0]).toBeCloseTo(-2.1)
    expect(beam.anchors[0]!.localPosition[2]).toBeCloseTo(1.6)
    expect(beam.points[0]).toEqual(mirror.points[1]!)
    expect(beam.points[1]).toEqual(mirror.points[0]!)
    expect(beam.points[2]).not.toEqual(mirror.points[2]!)
    expect(new Vector3(...beam.points[0]!).distanceTo(new Vector3(...beam.points[1]!))).toBeCloseTo(
      4.2,
    )
    const worldNormal = new Vector3(1, 0, 0).transformDirection(mesh.matrixWorld).toArray()
    const ring = pavilionEdge(
      fixture.id,
      level.id,
      asset,
      { ...config, range: 'loop' },
      worldNormal,
    )
    expect(ring.closed).toBe(true)
    expect(ring.boundary.edge).toBe(1)
    expect(ring.boundary.spans).toBe(4)
    expect(new Set(ring.points.map((p) => p.join(','))).size).toBe(4)
    expect(mountKind({ type: 'item', asset: { id: 'oak-WG03' } })).toBe('gazebo')
    expect(mountKind({ type: 'item', asset: { id: 'unknown' } })).toBeUndefined()
  } finally {
    useScene.setState(prev)
    sceneRegistry.nodes.delete(fixture.id)
    sceneRegistry.nodes.delete(level.id)
    mesh.geometry.dispose()
    mesh.material.dispose()
  }
})

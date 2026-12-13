import { expect, test } from 'bun:test'
import {
  type AnyNode,
  BuildingNode,
  createTerrainField,
  encodeTerrainField,
  ItemNode,
  LevelNode,
  MotionKey,
  MotionSegment,
  MotionTrack,
  nodeRegistry,
  registerNode,
  SiteNode,
  SlabNode,
  StairNode,
  StairSegmentNode,
  sceneRegistry,
  spatialGridManager,
  useScene,
} from '@pascal-app/core'
import { BoxGeometry, Group, Mesh, MeshBasicMaterial } from 'three'
import { createObjectMotionEvaluator, sampleObjectMotion } from './object-motion'

test('ground motion follows terrain below decks while free motion keeps its keyed height', () => {
  const restoreRegistry = nodeRegistry._snapshot()
  const previousScene = useScene.getState()
  const terrain = createTerrainField({ origin: [-4, -4], cols: 9, rows: 9, spacing: 1 })
  for (let row = 0; row < 9; row++)
    for (let col = 0; col < 9; col++) terrain.heights[row * 9 + col] = Math.max(0, col - 4) * 50
  const site = SiteNode.parse({ terrain: encodeTerrainField(terrain) })
  const building = BuildingNode.parse({ parentId: site.id })
  const level = LevelNode.parse({ parentId: building.id })
  const object = ItemNode.parse({
    parentId: level.id,
    asset: {
      id: 'cart',
      name: 'Cart',
      category: 'test',
      thumbnail: '',
      src: '/items/cart/model.glb',
    },
  })
  const deck = SlabNode.parse({
    parentId: level.id,
    elevation: 3,
    polygon: [
      [-3, -2],
      [3, -2],
      [3, 2],
      [-3, 2],
    ],
  })
  site.children = [building.id]
  building.children = [level.id]
  level.children = [object.id, deck.id]
  const points = [0, 2].map((time) =>
    MotionKey.parse({ time, position: [time, 0.2, 0], rotation: [0, 0, 0] }),
  )
  const segment = MotionSegment.parse({
    fromId: points[0]!.id,
    toId: points[1]!.id,
    path: 'line',
    followGround: true,
  })

  try {
    if (!nodeRegistry.get('item'))
      registerNode({
        kind: 'item',
        schema: ItemNode,
        schemaVersion: 1,
        category: 'utility',
        defaults: () => object,
        capabilities: {
          floorPlaced: {
            footprint: () => ({ dimensions: object.asset.dimensions, rotation: object.rotation }),
          },
        },
      })
    useScene.setState({
      nodes: Object.fromEntries(
        [site, building, level, object, deck].map((node) => [node.id, node]),
      ),
      rootNodeIds: [site.id],
    })
    spatialGridManager.handleNodeCreated(deck, level.id)
    expect(
      spatialGridManager.getSlabSupportForItem(level.id, [1, 0, 0], [1, 1, 1], [0, 0, 0]).slabId,
    ).toBe(deck.id)

    const track = MotionTrack.parse({
      nodeId: object.id,
      parentId: level.id,
      points,
      segments: [segment],
    })
    const grounded = createObjectMotionEvaluator(track)
    expect(grounded.sample(1)?.position).toEqual([1, 0.5, 0])
    expect(grounded.positionAt(0, 1).toArray()).toEqual([2, 1, 0])
    expect(
      createObjectMotionEvaluator({
        ...track,
        segments: [{ ...segment, followGround: false }],
      }).sample(1)?.position,
    ).toEqual([1, 0.2, 0])
  } finally {
    spatialGridManager.handleNodeDeleted(deck.id, deck.type, level.id)
    useScene.setState(previousScene)
    restoreRegistry()
  }
})

function fixture() {
  const scene = useScene.getState()
  const restoreRegistry = nodeRegistry._snapshot()
  const site = SiteNode.parse({})
  const building = BuildingNode.parse({
    parentId: site.id,
    position: [5, 0, -2],
    rotation: [0, 0.4, 0],
  })
  const level = LevelNode.parse({ parentId: building.id })
  site.children = [building.id]
  building.children = [level.id]
  const item = (width: number, height: number, position = [0, 0, 0]) =>
    ItemNode.parse({
      parentId: level.id,
      position,
      asset: {
        id: 'cart',
        name: 'Cart',
        category: 'test',
        thumbnail: '',
        src: '/items/cart/model.glb',
        dimensions: [width, height, width],
      },
    })
  const actor = item(0.2, 0.3)
  if (!nodeRegistry.get('item'))
    registerNode({
      kind: 'item',
      schema: ItemNode,
      schemaVersion: 1,
      category: 'utility',
      defaults: () => actor,
      capabilities: {
        floorPlaced: {
          footprint: () => ({ dimensions: actor.asset.dimensions, rotation: actor.rotation }),
        },
      },
    })
  const meshes = new Map<string, Group>()
  function load(...children: AnyNode[]) {
    level.children = [actor, ...children]
      .filter((node) => node.parentId === level.id)
      .map((node) => node.id)
    useScene.setState({
      nodes: Object.fromEntries(
        [site, building, level, actor, ...children].map((node) => [node.id, node]),
      ),
      rootNodeIds: [site.id],
    })
  }
  function track(positions: number[][], maxStepHeight?: number, node = actor) {
    const points = positions.map((position, time) =>
      MotionKey.parse({ time, position, rotation: [0, 0, 0] }),
    )
    const segments = points.slice(1).map((point, i) =>
      MotionSegment.parse({
        fromId: points[i]!.id,
        toId: point.id,
        path: 'line',
        followGround: true,
        maxStepHeight,
      }),
    )
    return MotionTrack.parse({ nodeId: node.id, parentId: level.id, points, segments })
  }
  return {
    actor,
    item,
    level,
    building,
    load,
    track,
    geometry(node: ReturnType<typeof item>, boxes: number[][]) {
      const group = new Group()
      for (const [w, h, d, x, y, z] of boxes) {
        const mesh = new Mesh(new BoxGeometry(w, h, d), new MeshBasicMaterial())
        mesh.position.set(x!, y!, z!)
        group.add(mesh)
      }
      // The registered model pose may already include a playback or exploded-view offset.
      group.position.set(0, 100, 0)
      sceneRegistry.nodes.set(node.id, group)
      meshes.set(node.id, group)
    },
    cleanup() {
      for (const [id, group] of meshes) {
        sceneRegistry.nodes.delete(id)
        group.traverse((object) => {
          if (object instanceof Mesh) {
            object.geometry.dispose()
            object.material.dispose()
          }
        })
      }
      useScene.setState(scene)
      restoreRegistry()
    },
  }
}

test('straight treads lead through a quarter-turn landing onto the next storey', () => {
  const f = fixture()
  f.level.height = 0.6
  const upperLevel = LevelNode.parse({ parentId: f.building.id, level: 1 })
  f.building.children.push(upperLevel.id)
  const stair = StairNode.parse({ parentId: f.level.id, totalRise: 0.6, position: [0, 0, 0] })
  const lower = StairSegmentNode.parse({
    parentId: stair.id,
    width: 1,
    length: 0.8,
    height: 0.3,
    stepCount: 2,
  })
  const landing = StairSegmentNode.parse({
    parentId: stair.id,
    width: 1,
    length: 1,
    height: 0,
    segmentType: 'landing',
  })
  const upper = StairSegmentNode.parse({
    parentId: stair.id,
    width: 1,
    length: 0.8,
    height: 0.3,
    stepCount: 2,
    attachmentSide: 'left',
  })
  const deck = SlabNode.parse({
    parentId: upperLevel.id,
    elevation: 0,
    polygon: [
      [1.3, 0.8],
      [3, 0.8],
      [3, 1.8],
      [1.3, 1.8],
    ],
  })
  stair.children = [lower.id, landing.id, upper.id]
  upperLevel.children = [deck.id]
  const poses = [
    [0, 0, -0.6],
    [0, 0, 1.3],
    [2.5, 0, 1.3],
  ]
  try {
    f.load(stair, lower, landing, upper, upperLevel, deck)
    const track = f.track(poses)
    const clear = createObjectMotionEvaluator(track)
    expect(clear.blockage).toBeNull()
    expect(clear.sample(0.38)!.position[1]).toBeCloseTo(0.15)
    expect(clear.sample(1)!.position[1]).toBeCloseTo(0.3)
    expect(clear.sample(1.3)!.position[1]).toBeCloseTo(0.45)
    expect(clear.sample(2)!.position).toEqual([2.5, 0.6, 1.3])

    const stoppedTrack = f.track(poses, 0.1)
    const stopped = createObjectMotionEvaluator(stoppedTrack)
    expect(stopped.blockage?.reason).toBe('step-too-high')
    expect(stopped.blockage?.height).toBeCloseTo(0.15)
    expect(stopped.blockage!.position[2]).toBeCloseTo(-0.1, 3)
    expect(stopped.sample(2)).toEqual(sampleObjectMotion(stoppedTrack, 1))
    expect(stopped.sample(2)!.position).toEqual(stopped.blockage?.position)
    expect(stopped.positionAt(0, 1).z).toBeCloseTo(poses[1]![2]!)
  } finally {
    f.cleanup()
  }
})

test('mesh clearance distinguishes a clear table opening, the tabletop and a thin leg', () => {
  const f = fixture()
  const tall = f.item(0.2, 0.9)
  const table = f.item(2, 0.8)
  try {
    f.load(tall, table)
    f.geometry(table, [
      [2, 0.1, 1, 0, 0.75, 0],
      [0.02, 0.7, 0.004, -0.8, 0.35, -0.321],
      [0.02, 0.7, 0.004, 0.8, 0.35, -0.321],
      [0.02, 0.7, 0.004, -0.8, 0.35, 0.321],
      [0.02, 0.7, 0.004, 0.8, 0.35, 0.321],
    ])
    const path = [
      [0, 0, -2],
      [0, 0, 2],
    ]
    const clear = createObjectMotionEvaluator(f.track(path))
    expect(clear.blockage).toBeNull()
    expect(clear.sample(1)!.position).toEqual(path[1]!)

    const tallTrack = f.track(path, undefined, tall)
    const topHit = createObjectMotionEvaluator(tallTrack)
    expect(topHit.blockage?.reason).toBe('clearance')
    expect(topHit.blockage?.obstacleId).toBe(table.id)
    expect(topHit.sample(1)!.position[2]).toBeCloseTo(-0.6, 3)
    expect(topHit.sample(1)).toEqual(sampleObjectMotion(tallTrack, 0.9))

    const legHit = createObjectMotionEvaluator(
      f.track([
        [0.8, 0, -2],
        [0.8, 0, 2],
      ]),
    )
    expect(legHit.blockage?.reason).toBe('clearance')
    expect(legHit.sample(1)!.position[2]).toBeCloseTo(-0.423, 3)
  } finally {
    f.cleanup()
  }
})

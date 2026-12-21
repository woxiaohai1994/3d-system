import { expect, test } from 'bun:test'
import {
  type AnyNode,
  type AnyNodeId,
  type AnyNodeDefinition,
  LevelNode,
  WallNode,
  WindowNode,
  useScene,
  registerNode,
  nodeRegistry,
} from '@pascal-app/core'
import { stringLightDefinition } from './definition'
import { StringLightNode, type Vec3 } from './schema'
import { layoutOnHost } from './quick-layout'
import { captureLightAttachments } from './attachment'
import { planLightContext } from './plan-light'
import { resolveLightNode } from './resolved-light'
import { makeLayout } from './layout'
import { removeSupport } from './support-operations'

for (const atomic of [false, true])
  test(`opening fixtures and mixed paths share one undo step (atomic=${atomic})`, () => {
    const previous = useScene.getState(),
      restore = nodeRegistry._snapshot()
    if (!nodeRegistry.get(stringLightDefinition.kind))
      registerNode(stringLightDefinition as unknown as AnyNodeDefinition)
    const level = LevelNode.parse({ level: 0 })
    const wall = WallNode.parse({ parentId: level.id, start: [0, 0], end: [8, 0], thickness: 0.2 })
    const win = WindowNode.parse({
      parentId: wall.id,
      wallId: wall.id,
      position: [4, 1.8, 0],
      width: 1.6,
      height: 1.6,
    })
    const hosts = { [level.id]: level, [wall.id]: wall, [win.id]: win }
    const frame = captureLightAttachments(
      StringLightNode.parse({
        ...layoutOnHost(hosts, win.id),
        parentId: level.id,
        quickMount: 'window',
        surfaceTargets: [win.id],
      }),
      hosts,
    )
    const points: Vec3[] = [
      [1, 2.645, 0.155],
      [2, 2.645, 0.155],
      frame.points[2]!,
      [6, 2.645, 0.155],
      [7, 2.645, 0.155],
    ]
    const mixed = StringLightNode.parse({
      parentId: level.id,
      points,
      curve: 'straight',
      surfaceTargets: [wall.id, win.id],
      anchors: points.map((p, index) =>
        index === 2
          ? frame.anchors[2]
          : { index, nodeId: wall.id, localPosition: p, referencePosition: p },
      ),
    })
    const independent = StringLightNode.parse({
      parentId: level.id,
      points: points.slice(0, 2),
      anchors: mixed.anchors.slice(0, 2),
    })
    const graph = {
      ...hosts,
      [wall.id]: { ...wall, children: [win.id] },
      [level.id]: { ...level, children: [wall.id, frame.id, mixed.id, independent.id] },
      [frame.id]: frame,
      [mixed.id]: mixed,
      [independent.id]: independent,
    }
    const state = () => useScene.getState()
    const read = (id: string) => (state().nodes as Record<string, unknown>)[id]
    const resolve = (id: string) => {
      const n = StringLightNode.parse(read(id))
      return resolveLightNode(n, planLightContext(n, read, state().nodes)).node
    }
    try {
      useScene.setState({
        nodes: graph as unknown as Record<AnyNodeId, AnyNode>,
        rootNodeIds: [level.id],
        readOnly: false,
      })
      useScene.temporal.getState().resume()
      state().applyNodeChanges({
        update: [{ id: win.id, data: { width: 2.4, windowType: 'casement' } }],
      })
      const changed = resolve(frame.id)
      expect(changed.points[2]![0] - changed.points[1]![0]).toBeCloseTo(2.4 - win.frameThickness)
      expect(read(win.id)).toMatchObject({ windowType: 'casement' })
      const last = resolve(mixed.id)
      useScene.temporal.getState().clear()
      if (atomic) state().applyNodeChanges({ delete: [win.id] })
      else state().deleteNode(win.id)
      expect(read(frame.id)).toBeUndefined()
      expect(read(independent.id)).toEqual(independent)
      expect(useScene.temporal.getState().pastStates).toHaveLength(1)
      const saved = JSON.stringify(read(mixed.id))
      expect(saved).not.toContain(win.id)
      const broken = StringLightNode.parse(JSON.parse(saved))
      expect(broken.points).toEqual(last.points)
      expect(broken.missingSupports).toEqual([2])
      expect(broken.anchors.map((a) => a.index)).toEqual([0, 1, 3, 4])
      const layout = makeLayout(broken)
      expect(layout.runs).toHaveLength(2)
      expect(layout.length).toBeCloseTo(2)
      expect(layout.bulbs.every((b) => b.position[0] <= 2.001 || b.position[0] >= 5.999)).toBe(true)
      expect(removeSupport(broken, 0).missingSupports).toEqual([1])
      expect(removeSupport(broken, 2).missingSupports).toEqual([])
      useScene.temporal.getState().undo()
      expect(resolve(frame.id).points).toEqual(changed.points)
      expect(resolve(mixed.id).points).toEqual(last.points)
      useScene.temporal.getState().redo()
      expect(read(frame.id)).toBeUndefined()
      expect(read(mixed.id)).toEqual(broken)
      const other = WindowNode.parse({ ...win, id: undefined })
      state().applyNodeChanges({ create: [{ node: other, parentId: wall.id }] })
      expect(read(frame.id)).toBeUndefined()
      expect(read(mixed.id)).toEqual(broken)
    } finally {
      useScene.setState(previous)
      useScene.temporal.getState().clear()
      restore()
    }
  })

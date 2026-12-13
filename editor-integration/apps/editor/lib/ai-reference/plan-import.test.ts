import { expect, test } from 'bun:test'
import { buildPlanChanges, newPlanScene } from './plan-import'
import { referencePlan } from './reference-image'
const alignment = { x: 0, z: 0, degrees: 0, scale: 1 }
const plan = referencePlan.parse({
  scale: 'estimated',
  walls: [
    { start: [0, 0], end: [7, 0] },
    { start: [7, 0], end: [7, 4] },
  ],
  rooms: [
    {
      name: '客厅',
      polygon: [
        [0, 0],
        [7, 0],
        [7, 4],
        [0, 4],
      ],
    },
  ],
  openings: [
    { kind: 'door', wall: 0, fraction: 0.3, width: 0.9 },
    { kind: 'window', wall: 1, fraction: 0.5, width: 1.2 },
  ],
})
test('fresh plan creates one linked graph with hosted openings, alignment matches even reversed walls', () => {
  const { name, graph } = newPlanScene(plan, alignment)
  expect(name).toContain('估算')
  const nodes = Object.values(graph.nodes),
    level = nodes.find((n) => n.type === 'level')!
  expect(nodes.map((n) => n.type).sort()).toEqual([
    'building',
    'door',
    'level',
    'site',
    'wall',
    'wall',
    'window',
    'zone',
  ])
  for (const node of nodes)
    if (node.parentId)
      expect(
        (graph.nodes[node.parentId as keyof typeof graph.nodes] as { children: string[] }).children,
      ).toContain(node.id)
  expect(buildPlanChanges(plan, level.id, nodes, alignment).additions).toHaveLength(0)
  const reversed = {
    ...plan,
    walls: plan.walls.map((w) => ({ start: w.end, end: w.start })),
    openings: plan.openings.map((o) => ({ ...o, fraction: 1 - o.fraction })),
  }
  expect(buildPlanChanges(reversed, level.id, nodes, alignment).additions).toHaveLength(0)
  expect(
    buildPlanChanges(plan, level.id, nodes, { ...alignment, x: 100, degrees: 90, scale: 2 })
      .additions,
  ).toHaveLength(5)
  const overlap = buildPlanChanges(
    { ...plan, walls: [{ start: [0, 0], end: [4, 0] }], openings: [], rooms: [] },
    level.id,
    nodes,
    alignment,
  )
  expect(overlap.conflictingWalls).toBe(1)
  expect(overlap.additions).toHaveLength(0)
})
test('invalid parent or zero length walls are rejected before generating any nodes', () => {
  expect(
    referencePlan.safeParse({ ...plan, openings: [{ ...plan.openings[0], wall: 5 }] }).success,
  ).toBe(false)
  expect(
    referencePlan.safeParse({ ...plan, walls: [{ start: [0, 0], end: [0, 0] }] }).success,
  ).toBe(false)
})

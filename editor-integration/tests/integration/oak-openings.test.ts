import { expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { calculateLevelMiters, sceneRegistry, WindowNode } from '@pascal-app/core'
import { buildWindowPreviewMesh } from '@pascal-app/viewer'
import * as T from 'three'
import { oakAssembly, oakScenes } from '../../apps/editor/lib/backlot/oak-scenes'
import { builtinRecords } from '../../apps/editor/lib/model-assets/builtins'
import layouts from '../../apps/editor/lib/model-assets/oak-windows.json'
import { windowGrids } from '../../packages/nodes/src/window/layouts'
import { generateExtrudedWall } from '../../packages/viewer/src/systems/wall/wall-system'

test('all residential cutouts are clear, disjoint, and resize with the opening', () => {
  let tested = 0,
    resizes = 0
  const miss: unknown[] = [],
    overlap: unknown[] = [],
    blocked: unknown[] = []
  for (const { key } of oakScenes) {
    const a = oakAssembly(
      key,
      JSON.parse(
        readFileSync(
          join(import.meta.dir, '../../apps/editor/public/backlot/oak/parts', `${key}.json`),
          'utf8',
        ),
      ),
      builtinRecords,
    )
    const walls = Object.values(a.nodes).filter((n) => n.type === 'wall')
    const miters = calculateLevelMiters(walls)
    for (const wall of walls) {
      if (!wall.children.length) continue
      sceneRegistry.nodes.set(wall.id, new T.Mesh())
      const children = wall.children
        .map((id) => a.nodes[id]!)
        .filter((n) => n.type === 'window' || n.type === 'door')
      const material = new T.MeshBasicMaterial({ side: T.DoubleSide })
      const m = new T.Mesh(generateExtrudedWall(wall, children, miters), material)
      const hits = (mesh: T.Mesh, x: number, y: number) =>
        new T.Raycaster(new T.Vector3(x, y, 2), new T.Vector3(0, 0, -1)).intersectObject(mesh)
          .length > 0
      for (const n of children) {
        tested++
        const [x, y] = n.position
        if (hits(m, x, y)) miss.push([key, n.name, x, y])
        for (const other of children)
          if (
            n !== other &&
            Math.abs(x - other.position[0]) < (n.width + other.width) / 2 &&
            Math.abs(y - other.position[1]) < (n.height + other.height) / 2
          )
            overlap.push([key, n.name, other.name])
        if (n.type !== 'window') continue
        const smaller = children.map((o) =>
          o === n ? { ...n, width: n.width * 0.65, height: n.height * 0.65 } : o,
        )
        const mesh = new T.Mesh(generateExtrudedWall(wall, smaller, miters), material)
        const u = x + n.width * 0.42,
          v = y + n.height * 0.42
        if (
          hits(m, u, y) ||
          hits(m, x, v) ||
          !hits(mesh, u, y) ||
          !hits(mesh, x, v) ||
          hits(mesh, x, y)
        )
          blocked.push([key, n.name, x, y])
        resizes++
        mesh.geometry.dispose()
      }
      m.geometry.dispose()
      material.dispose()
      sceneRegistry.nodes.delete(wall.id)
    }
  }
  expect({ tested, resizes, miss, overlap, blocked }).toEqual({
    tested: 469,
    resizes: 287,
    miss: [],
    overlap: [],
    blocked: [],
  })
}, 60000)

test('measured openings and inspector use the same distinct layouts and actual pane geometry', () => {
  const values = Object.values(layouts)
  expect(values).toHaveLength(68)
  const grids = windowGrids(values)
  expect(grids).toHaveLength(12)
  expect(windowGrids([...values, { columns: 4, split: true, top: 32 }])).toHaveLength(13)
  for (const { columns, top, split } of values) {
    expect(
      grids.filter(
        ([c, r, , , t, s]) =>
          c === columns && r === (top ? 2 : 1) && (t ?? 0) === top && !!s === split,
      ),
    ).toHaveLength(1)
  }
  for (const [columns, rows, zh, , top, split] of grids) {
    const node = WindowNode.parse({
      windowType: 'fixed',
      width: 1.8,
      height: 1.45,
      columnRatios: Array(columns).fill(1),
      rowRatios: top ? [top, 100 - top] : Array(rows).fill(1),
      splitTopRow: split,
    })
    let panes = 0
    buildWindowPreviewMesh(node).traverse((o) => {
      if (o instanceof T.Mesh) {
        if (o.userData.slotId === 'glass') panes++
        o.geometry.dispose()
      }
    })
    expect([zh, panes]).toEqual([zh, columns * (rows + (split ? 1 : 0))])
  }
})

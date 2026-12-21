import { describe, expect, test } from 'bun:test'
import {
  BoxGeometry,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  Ray,
  Vector3,
} from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { pickRow, repeatedSurfaces } from './repeated-surface'

describe('repeated surfaces across object formats', () => {
  for (const type of ['merged', 'split', 'instances']) {
    test(type + ' detects a row across slots in both directions after rotating the model', () => {
      const root = new Group()
      const g = new BoxGeometry(0.09, 0.8, 0.044)
      const mm = Array.from({ length: 30 }, (_, i) =>
        new Matrix4().makeTranslation(i * 0.135, 0.4, 0),
      )
      if (type === 'merged')
        root.add(new Mesh(mergeGeometries(mm.map((m) => g.clone().applyMatrix4(m)))))
      else if (type === 'instances') {
        const mesh = new InstancedMesh(g, new MeshBasicMaterial(), mm.length)
        mm.forEach((m, i) => mesh.setMatrixAt(i, m))
        root.add(mesh)
      } else
        for (const m of mm) {
          const part = new Mesh(g)
          part.applyMatrix4(m)
          root.add(part)
        }
      root.position.set(6, 1, 4)
      root.rotation.y = 0.73
      const rows = repeatedSurfaces(root)
      expect(rows).toHaveLength(2)
      for (const side of [1, -1]) {
        const ray = new Ray(
          new Vector3(0.135 * 4.5, 0.57, 3 * side),
          new Vector3(0, 0, -side),
        ).applyMatrix4(root.matrixWorld)
        const f = pickRow(rows, ray)!
        expect(f.stations).toHaveLength(30)
        expect(f.section![1][1]).toBeCloseTo(1.57, 6)
        expect(new Vector3(...f.section![0]).distanceTo(new Vector3(...f.section![1]))).toBeCloseTo(
          3.915,
          5,
        )
        expect(pickRow(rows, ray, 1)).toBeUndefined()
      }
    })
  }
  test('gates, another level and single parts stay separate', () => {
    const root = new Group()
    for (const x of [0, 0.2, 0.4, 1.4, 1.6, 1.8, 2.0, 3]) {
      const board = new Mesh(new BoxGeometry(0.12, 1, 0.06))
      board.position.x = x
      root.add(board)
    }
    const level = root.clone()
    level.position.y = 3
    root.add(level)
    const rows = repeatedSurfaces(root)
    const pick = (x: number) =>
      pickRow(rows, new Ray(new Vector3(x, 0, 3), new Vector3(0, 0, -1)))?.stations
    expect(pick(0.1)).toHaveLength(3)
    expect(pick(1.6)).toHaveLength(4)
    expect(pick(0.9)).toBeUndefined()
    expect(pick(3)).toBeUndefined()
  })
})

test('sections of a tilted facade stay on the plane at different heights', () => {
  const root = new Group()
  root.rotation.x = 0.33
  for (let i = 0; i < 6; i++) {
    const panel = new Mesh(new BoxGeometry(0.85, 1, 0.12))
    panel.position.x = i
    root.add(panel)
  }
  const rows = repeatedSurfaces(root)
  for (const y of [-0.32, 0.16, 0.37]) {
    const ray = new Ray(new Vector3(0.6, y, 5), new Vector3(0, 0, -1))
    const face = pickRow(rows, ray)!
    expect(face.stations).toHaveLength(6)
    for (const p of face.section!) {
      expect(p[1]).toBeCloseTo(y, 6)
      expect(root.worldToLocal(new Vector3(...p)).z).toBeCloseTo(0.06, 5)
    }
  }
})

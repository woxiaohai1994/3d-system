import { expect, test } from 'bun:test'
import { capturePointAttachment, resolvePointAttachment, WindowNode } from '@pascal-app/core'
import { Ray, Vector3 } from 'three'
import { createSurfaceQuery } from '../../lib/surface-query'
import { buildWindowPreviewMesh } from './window-system'

for (const kind of ['bow', 'bay'] as const) {
  test(`${kind} cap front follows the same profile as a frame attachment`, () => {
    const original = WindowNode.parse({
      width: 2,
      height: 2,
      frameThickness: 0.06,
      frameDepth: 0.08,
      sill: false,
    })
    const host = WindowNode.parse({ ...original, windowType: kind })
    const root = buildWindowPreviewMesh(host)
    root.position.set(0, 0, 0)
    root.updateMatrixWorld(true)
    const q = createSurfaceQuery()
    for (const x of [0, 0.24, 0.72]) {
      for (const y of [0.956, -0.956, 0.985]) {
        const link = capturePointAttachment(original, [x, y, 0.07], { [host.id]: original })!
        const p = resolvePointAttachment(link, { [host.id]: host })!
        const hit = q(
          new Ray(new Vector3(x, y, 1), new Vector3(0, 0, -1)),
          [{ id: host.id, object: root }],
          { accept: (m) => m !== root && m.name !== 'cutout' },
        )
        expect(hit?.object.userData.slotId).toBe('frame')
        expect(p[2] - hit!.point[2]).toBeCloseTo(0.03, 5)
      }
    }
  })
}
test('a bow pane can be hit from either side without the root or opening proxy', () => {
  const host = WindowNode.parse({ width: 2, height: 2, windowType: 'bow' })
  const root = buildWindowPreviewMesh(host)
  root.position.set(0, 0, 0)
  root.updateMatrixWorld(true)
  const q = createSurfaceQuery()
  for (const sign of [-1, 1]) {
    const hit = q(
      new Ray(new Vector3(0, 0, sign), new Vector3(0, 0, -sign)),
      [{ id: host.id, object: root }],
      { accept: (m) => m !== root && m.name !== 'cutout' },
    )
    expect(hit?.object.userData.slotId).toBe('glass')
    expect(hit!.normal[2] * sign).toBeGreaterThan(0.99)
  }
})

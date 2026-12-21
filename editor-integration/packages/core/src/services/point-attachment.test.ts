import { expect, test } from 'bun:test'
import { SlabNode, WindowNode } from '../schema'
import { capturePointAttachment, resolvePointAttachment } from './point-attachment'

test('fixed offsets follow slab edges and topology changes require a rebind', () => {
  const slab = SlabNode.parse({
    polygon: [
      [0, 0],
      [4, 0],
      [4, 1],
      [0, 1],
    ],
  })
  const wider = SlabNode.parse({
    ...slab,
    polygon: [
      [1, 2],
      [8, 2],
      [8, 4],
      [1, 4],
    ],
  })
  for (const t of [0, 0.2, 0.5, 1]) {
    const link = capturePointAttachment(slab, [t * 4, 0.014, -0.12], { [slab.id]: slab })!
    const point = resolvePointAttachment(link, { [slab.id]: wider })!
    expect(point[0]).toBeCloseTo(1 + 7 * t)
    expect(point[1]).toBeCloseTo(0.014)
    expect(point[2]).toBeCloseTo(1.88)
    expect(
      resolvePointAttachment(link, { [slab.id]: { ...slab, polygon: slab.polygon.slice(0, -1) } }),
    ).toBeNull()
  }
})

test('a frame keeps its trim fraction, outward clearance and physical side when flipped', () => {
  const host = WindowNode.parse({ width: 2, height: 2, frameThickness: 0.08, frameDepth: 0.12 })
  const link = capturePointAttachment(host, [0.94, 0, 0.085], { [host.id]: host })!
  expect(link.parameters.frameT).toBeCloseTo(0.25, 6)
  const next = WindowNode.parse({
    ...host,
    width: 3,
    frameThickness: 0.1,
    frameDepth: 0.16,
    rotation: [0, Math.PI, 0],
  })
  const p = resolvePointAttachment(link, { [host.id]: next })!
  expect(p[0]).toBeCloseTo(-1.425, 6)
  expect(p[1]).toBeCloseTo(0, 6)
  expect(p[2]).toBeCloseTo(-0.105, 6)
})

test('a rounded corner stays on trim after a shallow arch, never promote pane and external points', () => {
  const host = WindowNode.parse({
    width: 2,
    height: 2,
    frameThickness: 0.06,
    frameDepth: 0.08,
    openingShape: 'rounded',
    openingRadiusMode: 'individual',
    openingCornerRadii: [0.8, 0.1, 0.3, 0.2],
  })
  const c = 0.2 + 0.77 / Math.sqrt(2)
  for (const side of [1, -1]) {
    const link = capturePointAttachment(host, [-c, c, side * 0.06], { [host.id]: host })!
    expect(link.parameters.frameT).toBeCloseTo(0.5, 5)
    for (const archHeight of [0.01, 0.85, 1.95]) {
      const next = WindowNode.parse({ ...host, width: 2.5, openingShape: 'arch', archHeight })
      const p = resolvePointAttachment(link, { [host.id]: next })!
      expect(capturePointAttachment(next, p, { [host.id]: next })!.parameters.frameT).toBeCloseTo(
        0.5,
        4,
      )
      expect(p[2]).toBeCloseTo(side * 0.06)
    }
  }
  for (const point of [
    [0, 0, 0.06],
    [1.01, 0, 0.06],
    [0.96, 0, 0.01],
  ] as [number, number, number][])
    expect(
      capturePointAttachment(host, point, { [host.id]: host })!.parameters.frameT,
    ).toBeUndefined()
})

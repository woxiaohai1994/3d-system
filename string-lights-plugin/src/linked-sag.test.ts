import { expect, test } from 'bun:test'
import { bezierPoint, pathPointDistance } from '@pascal-app/core'
import { appendLightPoint, draftPath, draftTangent, undoLightPoint } from './drafting'
import { buildCable } from './layout'
import {
  editableHandle,
  linkedSag,
  pathHandles,
  reshapeKnot,
  sagAfterDrag,
  spanDepth,
} from './light-path'
import { LightSettings, type Vec3 } from './schema'
import { setDraft, useLightDraft } from './store'

const points: Vec3[] = [
  [0, 3, 0],
  [2, 2, 1],
  [3, 4, 1],
  [6, 3, 3],
]
const original = LightSettings.parse({
  points,
  sag: 0.32,
  spanKinds: ['sag', 'sag', 'sag'],
  naturalness: 0.9,
  seed: 348,
  anchors: points.map((p, index) => ({
    index,
    nodeId: 'rail',
    localPosition: p,
    referencePosition: p,
  })),
})
function midpoint(n: LightSettings, i: number) {
  return bezierPoint(n.points[i]!, n.points[(i + 1) % n.points.length]!, pathHandles(n, i), 0.5)
}

for (const mode of ['sag', 'bezier'] as const) {
  test('dragging while drawing retains ' + mode + ' through undo and a new endpoint', () => {
    const before = useLightDraft.getState()
    try {
      useLightDraft.setState({
        settings: LightSettings.parse({ curve: mode }),
        points: [],
        anchors: [],
        quick: mode,
        shape: null,
        extension: undefined,
        automatic: null,
      })
      const offset: Vec3 = [0.5, -0.025, 0.12]
      appendLightPoint(points[0]!, [])
      appendLightPoint(points[1]!, [])
      setDraft(draftTangent(useLightDraft.getState().settings, 1, offset))
      appendLightPoint(points[2]!, [], [0.4, 0.33, 0])
      undoLightPoint()
      appendLightPoint(points[3]!, [])
      const n = draftPath(useLightDraft.getState())
      expect(n.curve).toBe(mode)
      expect(n.spanKinds).toEqual([mode, mode])
      expect(editableHandle(n, 1, 'outgoing')).toEqual(offset)
      expect(editableHandle(n, 1, 'incoming')).toEqual([-offset[0], -offset[1], -offset[2]])
      expect(n.tangents?.[2]).toBeNull()
      const raised = { ...n, ...linkedSag(n, n.sag - 0.15) }
      const cable = buildCable(n)
      expect(buildCable(raised).every((v, i) => pathPointDistance(v, cable[i]!) < 1e-8)).toBe(
        mode === 'bezier',
      )
    } finally {
      useLightDraft.setState(before)
    }
  })
}

for (const style of ['smooth', 'corner'] as const) {
  test(
    style + ' controls keep the three suspended spans linked after tangent editing and reload',
    () => {
      const first = { ...original, ...reshapeKnot(original, 1, style) }
      const edited = {
        ...first,
        ...reshapeKnot(first, 1, {
          side: 'outgoing',
          offset: [0.38, 0.19, 0.07],
          independent: true,
        }),
      }
      expect(pathHandles(first, 0)).toEqual(pathHandles(edited, 0))
      expect(editableHandle(edited, 1, 'outgoing')).toEqual([0.38, 0.19, 0.07])
      expect(edited.spanKinds).toEqual(['sag', 'sag', 'sag'])
      expect(edited.anchors).toEqual(original.anchors)
      const saved = LightSettings.parse(JSON.parse(JSON.stringify(edited)))
      expect(buildCable(saved)).toEqual(buildCable(edited))
      for (const grabbed of [0, 1, 2]) {
        const moved = { ...saved, ...linkedSag(saved, sagAfterDrag(saved, grabbed, -0.23)) }
        expect(moved.tangents).toEqual(saved.tangents)
        expect(moved.points).toEqual(points)
        for (const i of [0, 1, 2]) {
          const diff = midpoint(saved, i)[1] - midpoint(moved, i)[1]
          expect(diff).toBeGreaterThan(0)
          expect(diff).toBeCloseTo(spanDepth(moved, i) - spanDepth(saved, i), 10)
          if (i === grabbed) expect(diff).toBeCloseTo(0.23, 10)
        }
      }
    },
  )
}
test('editing a fixed cubic beside a suspended span cannot bake in gravity or unlink either adjacent suspension', () => {
  const n = {
    ...original,
    spanKinds: ['sag', 'bezier', 'sag', 'sag'] satisfies LightSettings['spanKinds'],
    closed: true,
  }
  const patch = reshapeKnot(n, 1, {
    side: 'outgoing',
    offset: [0.38, 0.19, 0.07],
    independent: true,
  })
  const edited = { ...n, ...patch }
  expect(edited.spanKinds).toEqual(n.spanKinds)
  expect(pathHandles(edited, 0)).toEqual(pathHandles(n, 0))
  const view = { ...edited, ...linkedSag(edited, sagAfterDrag(edited, 3, -0.14)) }
  expect(pathHandles(view, 1)).toEqual(pathHandles(edited, 1))
  for (const i of [0, 2, 3]) expect(midpoint(view, i)[1]).toBeLessThan(midpoint(edited, i)[1])
  expect(editableHandle({ ...edited, missingSupports: [0] }, 1, 'incoming')).toBeUndefined()
  expect(editableHandle({ ...edited, closed: false }, 0, 'incoming')).toBeUndefined()
})

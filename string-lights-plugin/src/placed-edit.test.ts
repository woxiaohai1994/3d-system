import { expect, test } from 'bun:test'
import { sceneRegistry, useLiveNodeOverrides } from '@pascal-app/core'
import { Group, Vector3 } from 'three'
import { buildCable, makeLayout } from './layout'
import { batchShape } from './batch-shape'
import {
  ALL_LINES,
  placedRows,
  changedRows,
  finishPlacedOnly,
  type InstallScope,
} from './install-plan'
import { straightForm, moveKnot } from './line-form'
import { useLayerView } from './light-layers'
import {
  bindPath,
  checkpoint,
  editLine,
  editAllLines,
  selectLine,
  lineMatrix,
  liftLine,
  lineHeight,
  manualPath,
  splitLine,
  translateLine,
  undoLineEdit,
  visibleSupports,
} from './placed-edit'
import { parseLightSettings, type Vec3 } from './schema'
import { useLightDraft } from './store'
import { resolveLightPoints } from './surface-anchors'

const points: Vec3[] = [
  [0, 1, 0],
  [2, 1, 0],
]
const base = parseLightSettings({
  curve: 'straight',
  spacing: 0.1,
  points,
  anchors: points.map((p, index) => ({
    index,
    nodeId: 'item_edit',
    localPosition: p,
    referencePosition: p,
  })),
  lineStations: [0, 0.25, 0.5, 0.75, 1],
  lineForm: { ...straightForm, from: 0.25, to: 0.75 },
})
const row = { id: 'item_edit', key: 'item_edit', levelId: 'level_edit', label: '', settings: base }
const scope: InstallScope = {
  selected: [row.id],
  scope: 'single',
  excluded: [],
  focus: true,
  parts: [],
  lines: [row, { ...row }],
  existing: { saved: { ...row, key: 'saved' } },
}
test('manual endpoint can extend beyond the detected edge and stays attached through a rotated host and reload', () => {
  const level = new Group(),
    host = new Group(),
    light = new Group()
  level.rotation.y = 0.3
  level.position.set(10, 4, -3)
  host.rotation.y = -0.83
  host.position.set(0.5, 0.2, 0)
  level.add(host, light)
  level.updateMatrixWorld(true)
  sceneRegistry.nodes.set(row.levelId, level)
  sceneRegistry.nodes.set(row.id, host)
  try {
    const [start, end] = visibleSupports(base)
    expect(start).toEqual([0.5, 1, 0])
    expect(end).toEqual([1.5, 1, 0])
    const target: Vec3 = [3, 1, 0]
    const manual = bindPath(row, manualPath(base, [start!, target]), lineMatrix(row)!)
    const n = parseLightSettings(JSON.parse(JSON.stringify({ ...base, ...manual })))
    expect(n.lineStations).toBeUndefined()
    expect(buildCable(n)).toEqual([start!, target])
    expect(makeLayout(n).bulbs).toHaveLength(26)
    host.position.x += 0.25
    const moved = resolveLightPoints(n, light, (id) => sceneRegistry.nodes.get(id))
    expect(moved[0]![0]).toBeCloseTo(0.75, 6)
    expect(moved[1]![0]).toBeCloseTo(3.25, 6)
  } finally {
    sceneRegistry.nodes.delete(row.id)
    sceneRegistry.nodes.delete(row.levelId)
  }
})
test('whole cable translation preserves trimmed range and individual wave heights', () => {
  const n = {
    ...base,
    lineForm: moveKnot(
      { ...base.lineForm!, kind: 'wave', count: 2, snap: false },
      [],
      2,
      0.31,
      -0.24,
    ),
  }
  const delta = new Vector3(0.24, 0.38, -0.09)
  const patch = translateLine(n, delta)
  const path = buildCable(n),
    moved = buildCable({ ...n, ...patch })
  expect(patch.lineForm).toEqual(n.lineForm)
  expect(moved).toHaveLength(path.length)
  moved.forEach((p, i) => {
    expect(new Vector3(...p).sub(delta).distanceTo(new Vector3(...path[i]!))).toBeLessThan(1e-6)
  })
})
test('an added support uses the selected location, not the middle, and stays on the cable after shaping', () => {
  const patch = splitLine(base, new Vector3(0.8, 1, 0))
  expect(patch.anchors?.map((a) => a.index)).toEqual([0, 1, 2])
  const points = patch.points!
  expect(points[1]![0]).toBeCloseTo(0.8)
  points[1]![1] += 0.02
  const cable = buildCable({ ...base, ...patch, lineForm: { ...straightForm, kind: 'drape' } })
  expect(
    cable.some((p) => new Vector3(...p).distanceTo(new Vector3(...points[1]!)) < 1e-6),
  ).toBeTrue()
})
test('repeated drag previews are one undo, follow-up recognition never replaces a placed path or its neighbour', () => {
  const old = useLightDraft.getState(),
    view = useLayerView.getState()
  try {
    useLightDraft.setState({ install: scope, nodeId: null, settings: base, points })
    const previous = checkpoint(0)
    for (const x of [2.5, 3, 3.5])
      editLine(
        0,
        manualPath(base, [
          [0, 1, 0],
          [x, 1, 0],
        ]),
        previous,
      )
    editLine(0, { spacing: 0.13, bulbHead: 'c6', lineForm: { ...straightForm, kind: 'wave' } })
    useLightDraft.setState({
      points: [
        [1, 0, 0],
        [2, 0, 0],
      ],
      settings: parseLightSettings({}),
    })
    const d = useLightDraft.getState()
    expect(finishPlacedOnly(d, 0)).toBeTrue()
    expect(d.install?.lines?.[0]?.settings?.points[1]).toEqual([3.5, 1, 0])
    expect(d.install?.lines?.[1]).toBe(scope.lines![1]!)
    undoLineEdit()
    expect(useLightDraft.getState().install?.lines?.[0]?.settings?.points[1]).toEqual([3.5, 1, 0])
    undoLineEdit()
    expect(useLightDraft.getState().install?.lines).toBe(scope.lines!)
    editLine('saved', { spacing: 0.4 })
    expect(changedRows(useLightDraft.getState().install)).toHaveLength(1)
    expect(useLiveNodeOverrides.getState().get('saved')?.spacing).toBe(0.4)
    undoLineEdit()
    expect(changedRows(useLightDraft.getState().install)).toHaveLength(0)
    expect(useLiveNodeOverrides.getState().get('saved')).toBeUndefined()
  } finally {
    useLightDraft.setState(old, true)
    useLayerView.setState(view, true)
    useLiveNodeOverrides.getState().clear('saved')
  }
})

test('edit all stages saved and new lines together, keeps hand-edited points and undoes a slider in one step', () => {
  const old = useLightDraft.getState(),
    view = useLayerView.getState(),
    live = useLiveNodeOverrides.getState()
  try {
    const existing = { ...scope.existing, second: { ...row, key: 'second' } }
    useLightDraft.setState({
      install: { ...scope, existing, parts: undefined },
      settings: base,
      points,
    })
    const path = manualPath(base, [
      [0, 1, 0],
      [3.7, 1.6, 0],
    ])
    editLine('saved', path)
    selectLine(ALL_LINES)
    const read = () => useLightDraft.getState().install!
    expect(placedRows(read()).map(({ key }) => key)).toEqual(['saved', 'second', 0, 1])
    expect(finishPlacedOnly(useLightDraft.getState(), ALL_LINES)).toBeTrue()
    editAllLines((n) => batchShape(n, { kind: 'wave' }))
    const before = checkpoint(ALL_LINES)
    for (const spacing of [0.13, 0.26, 0.32]) editAllLines(() => ({ spacing }), before)
    expect(changedRows(read())).toHaveLength(2)
    for (const { row: r, key } of placedRows(read())) {
      expect(r.settings?.spacing).toBe(0.32)
      expect(r.settings?.lineForm?.kind).toBe('wave')
      expect(r.settings?.points).toEqual(key === 'saved' ? path.points : points)
      if (typeof key === 'string') expect(live.get(key)?.spacing).toBe(0.32)
    }
    editLine(1, { colors: ['#112233'] })
    expect(read().lines![0]!.settings!.colors).toEqual(base.colors)
    undoLineEdit()
    undoLineEdit()
    expect(useLayerView.getState().review).toBe(ALL_LINES)
    expect(read().lines).toBe(before.lines!)
    for (const key of ['saved', 'second']) {
      expect(live.get(key)?.spacing).toBeUndefined()
      expect(live.get(key)?.lineForm).toEqual(before.existing![key]!.settings!.lineForm)
    }
    undoLineEdit()
    expect(live.get('second')).toBeUndefined()
    expect(live.get('saved')).toEqual(path)
    const current = read()
    expect(() =>
      editAllLines((n) => (n === existing.second.settings ? { spacing: -1 } : { spacing: 0.21 })),
    ).toThrow()
    expect(read()).toBe(current)
    expect(live.get('saved')).toEqual(path)
  } finally {
    useLightDraft.setState(old, true)
    useLayerView.setState(view, true)
    useLiveNodeOverrides.setState(live, true)
  }
})

test('lifting a selection previews from the original points, keeps bindings and undoes in one step', () => {
  const previous = useLightDraft.getState(),
    view = useLayerView.getState()
  const level = new Group(),
    host = new Group()
  level.add(host)
  sceneRegistry.nodes.set(row.levelId, level)
  sceneRegistry.nodes.set(row.id, host)
  try {
    const higher = {
      ...row,
      settings: parseLightSettings({ ...base, ...liftLine(base, 0.65, row.levelId) }),
    }
    useLightDraft.setState({ install: { ...scope, lines: [row, higher], existing: undefined } })
    selectLine(1)
    selectLine(ALL_LINES)
    expect(useLayerView.getState().lastStrand).toBe(1)
    const start = checkpoint(ALL_LINES)
    for (const dy of [0.12, 0.27, -0.08]) editAllLines((n) => liftLine(n, dy, row.levelId), start)
    const [a, b] = useLightDraft.getState().install!.lines!
    expect(lineHeight(a!.settings!)).toBeCloseTo(0.92)
    expect(lineHeight(b!.settings!)).toBeCloseTo(1.57)
    expect(a!.settings!.anchors[1]!.localPosition).toEqual([2, 0.92, 0])
    expect(a!.settings!.lineForm).toEqual(base.lineForm)
    expect(a!.settings!.lineStations).toEqual(base.lineStations)
    undoLineEdit()
    expect(useLightDraft.getState().install!.lines).toBe(start.lines!)
  } finally {
    sceneRegistry.nodes.delete(row.id)
    sceneRegistry.nodes.delete(row.levelId)
    useLightDraft.setState(previous, true)
    useLayerView.setState(view, true)
  }
})

test('batch custom profiles inherit each path and leave its hand-edited supports intact', () => {
  const trimmed = {
    ...base,
    lineForm: { ...base.lineForm!, kind: 'wave' as const, depth: 0.24, count: 1 },
  }
  const custom = batchShape(trimmed, { kind: 'custom' })
  expect(custom.lineForm?.from).toBe(0.25)
  expect(custom.lineForm?.to).toBe(0.75)
  expect(custom.lineForm?.knots?.[1]?.y).toBeCloseTo(0.24)
  expect(custom.points).toBeUndefined()
  expect(custom.anchors).toBeUndefined()
  expect(batchShape({ ...trimmed, ...custom }, { kind: 'custom' })).toEqual({})
})

import { afterEach, expect, test } from 'bun:test'
import {
  ATTACHMENT_LIFECYCLE_EXTENSION,
  BuildingNode,
  ColumnNode,
  clearSceneHistory,
  LevelNode,
  nodeRegistry,
  registerNode,
  SiteNode,
  useScene,
} from '@pascal-app/core'
import { create } from '@react-three/test-renderer'
import { resetSceneForEditing } from '../lib/scene-reset'
import { type SaveStatus, useAutoSave } from './use-auto-save'

const originalWindow = globalThis.window
const originalStorage = globalThis.localStorage
const previousScene = useScene.getState()
let renderer: Awaited<ReturnType<typeof create>> | undefined

afterEach(async () => {
  await renderer?.unmount()
  renderer = undefined
  globalThis.window = originalWindow
  globalThis.localStorage = originalStorage
  useScene.setState(previousScene, true)
  clearSceneHistory()
})

function graph(count: number) {
  if (count === 0) return { nodes: {}, rootNodeIds: [] }
  const columns = Array.from({ length: count - 3 }, (_, index) =>
    ColumnNode.parse({ id: `column_autosave_${index}`, parentId: 'level_autosave' }),
  )
  const level = LevelNode.parse({
    id: 'level_autosave',
    parentId: 'building_autosave',
    children: columns.map((node) => node.id),
  })
  const building = BuildingNode.parse({
    id: 'building_autosave',
    parentId: 'site_autosave',
    children: [level.id],
  })
  const site = SiteNode.parse({ id: 'site_autosave', children: [building.id] })
  const nodes = [site, building, level, ...columns]
  return { nodes: Object.fromEntries(nodes.map((node) => [node.id, node])), rootNodeIds: [site.id] }
}

async function mount(
  loadedCount: number,
  guardAgainstSceneWipe?: boolean,
  save?: () => Promise<void>,
  local = false,
) {
  globalThis.window = new EventTarget() as unknown as Window & typeof globalThis
  useScene.setState({ ...graph(0), readOnly: false })
  clearSceneHistory()
  const writes: number[] = []
  const statuses: SaveStatus[] = []
  let controls: ReturnType<typeof useAutoSave> | undefined
  function Host(props: { guardAgainstSceneWipe?: boolean; isVersionPreviewMode?: boolean }) {
    controls = useAutoSave({
      ...props,
      onSave: local
        ? undefined
        : async (scene) => {
            writes.push(Object.keys(scene.nodes).length)
            await save?.()
          },
      onSaveStatusChange: (status) => statuses.push(status),
    })
    return null
  }
  renderer = await create(<Host guardAgainstSceneWipe={guardAgainstSceneWipe} />)
  useScene.setState(graph(loadedCount))
  clearSceneHistory()
  controls!.isLoadingSceneRef.current = false
  statuses.length = 0
  return {
    writes,
    statuses,
    controls: controls!,
    update: (props: { guardAgainstSceneWipe?: boolean; isVersionPreviewMode?: boolean }) =>
      renderer!.update(<Host {...props} />),
  }
}

test.each([
  'undo',
  'redo',
  'delete',
] as const)('autosave permits a 5 to 4 single-node %s', async (action) => {
  const { writes, statuses } = await mount(5)
  if (action === 'undo') {
    useScene.setState(graph(4))
    clearSceneHistory()
    useScene.setState(graph(5))
    useScene.temporal.getState().undo()
  } else if (action === 'redo') {
    useScene.getState().deleteNode('column_autosave_1')
    useScene.temporal.getState().undo()
    useScene.temporal.getState().redo()
  } else {
    useScene.getState().deleteNode('column_autosave_1')
  }
  expect(Object.keys(useScene.getState().nodes)).toHaveLength(4)
  await Bun.sleep(1100)
  expect(statuses).not.toContain('error')
  expect(writes).toEqual([4])
  expect(statuses.at(-1)).toBe('saved')
})

test('autosave permits a single-node deletion on exit', async () => {
  const { writes, statuses } = await mount(5)
  useScene.getState().deleteNode('column_autosave_1')
  window.dispatchEvent(new Event('pagehide'))
  expect(statuses).not.toContain('error')
  expect(writes).toEqual([4])
})

test('autosave blocks a full wipe and resumes after an allowed edit', async () => {
  const { writes, statuses, controls } = await mount(78)
  useScene.setState(graph(4))
  controls.saveNow()
  window.dispatchEvent(new Event('pagehide'))
  expect(statuses).toContain('error')
  expect(writes).toEqual([])
  useScene.setState(graph(5))
  controls.saveNow()
  await Bun.sleep(0)
  expect(writes).toEqual([5])
  expect(statuses.at(-1)).toBe('saved')
})

test('explicit reset persists the complete blank scene but does not disable the wipe guard', async () => {
  let saved = ''
  globalThis.localStorage = {
    setItem(_key: string, value: string) {
      saved = value
    },
  } as Storage
  const { statuses, controls } = await mount(78, true, undefined, true)
  resetSceneForEditing()
  const blank = JSON.parse(saved)
  expect(
    Object.values(blank.nodes)
      .map((node: any) => node.type)
      .sort(),
  ).toEqual(['building', 'level', 'site'])
  expect(blank.rootNodeIds).toHaveLength(1)
  expect(statuses.at(-1)).toBe('saved')
  window.dispatchEvent(new Event('pagehide'))
  expect(JSON.parse(saved)).toEqual(blank)

  useScene.setState(graph(78))
  controls.saveNow()
  await Bun.sleep(0)
  const populated = saved
  useScene.setState(graph(3))
  controls.saveNow()
  window.dispatchEvent(new Event('pagehide'))
  expect(statuses.at(-1)).toBe('error')
  expect(saved).toBe(populated)
})

test('collaboration scaffold deletion waits for persistence and reports saved', async () => {
  const idle = Promise.withResolvers<void>()
  const { writes, statuses } = await mount(78, false, () => idle.promise)
  useScene.setState(graph(4))
  await Bun.sleep(1100)
  expect(statuses).not.toContain('error')
  expect(writes).toEqual([4])
  expect(statuses).toEqual(['pending', 'saving'])
  idle.resolve()
  await Bun.sleep(0)
  expect(statuses).toEqual(['pending', 'saving', 'saved'])
})

test.each([
  'pagehide',
  'unmount',
])('collaboration scaffold deletion still flushes on %s', async (event) => {
  const { writes, statuses } = await mount(78, false)
  useScene.setState(graph(4))
  if (event === 'pagehide') window.dispatchEvent(new Event(event))
  else {
    await renderer!.unmount()
    renderer = undefined
  }
  expect(statuses).not.toContain('error')
  expect(writes).toEqual([4])
})

test('collaboration guard exemption preserves preview pause and resume', async () => {
  const { writes, statuses, update } = await mount(78, false)
  useScene.setState(graph(4))
  await update({ guardAgainstSceneWipe: false, isVersionPreviewMode: true })
  expect(statuses.at(-1)).toBe('paused')
  await Bun.sleep(1100)
  expect(writes).toEqual([])
  await update({ guardAgainstSceneWipe: false, isVersionPreviewMode: false })
  await Bun.sleep(1100)
  expect(writes).toEqual([4])
  expect(statuses.at(-1)).toBe('saved')
  expect(statuses).not.toContain('error')
})

test('changing guard ownership recovers an error and keeps the new stored baseline', async () => {
  const { writes, statuses, controls, update } = await mount(78)
  useScene.setState(graph(4))
  controls.saveNow()
  expect(statuses.at(-1)).toBe('error')
  await update({ guardAgainstSceneWipe: false })
  controls.saveNow()
  await Bun.sleep(0)
  expect(writes).toEqual([4])
  expect(statuses.at(-1)).toBe('saved')
  await update({ guardAgainstSceneWipe: true })
  useScene.setState(graph(3))
  controls.saveNow()
  await Bun.sleep(0)
  expect(writes).toEqual([4, 3])
  expect(statuses.at(-1)).toBe('saved')
})

test('collaboration callback failures still report error', async () => {
  const { writes, statuses, controls } = await mount(78, false, async () => {
    throw new Error('Collaboration failed')
  })
  useScene.setState(graph(4))
  controls.saveNow()
  await Bun.sleep(0)
  expect(writes).toEqual([4])
  expect(statuses).toEqual(['pending', 'saving', 'error'])
})

test('local storage failures report error, preserve dirty edits, and can retry on exit', async () => {
  let full = true
  let saved = ''
  globalThis.localStorage = {
    setItem(_key: string, value: string) {
      if (full) throw new DOMException('Storage full', 'QuotaExceededError')
      saved = value
    },
  } as Storage
  const { statuses, controls } = await mount(5, true, undefined, true)
  const edited = graph(5)
  edited.nodes.column_autosave_0!.name = 'Saved camera scene'
  useScene.setState(edited)
  controls.saveNow()
  await Bun.sleep(0)
  expect(statuses.at(-1)).toBe('error')
  expect(statuses).not.toContain('saved')
  expect(saved).toBe('')
  window.dispatchEvent(new Event('pagehide'))
  expect(statuses.at(-1)).toBe('error')
  full = false
  window.dispatchEvent(new Event('pagehide'))
  expect(JSON.parse(saved).nodes.column_autosave_0.name).toBe('Saved camera scene')
})

test.each([
  'save',
  'pagehide',
])('a single undo of a batch returns to the stored scene on %s', async (action) => {
  const { writes, controls, statuses } = await mount(4)
  useScene.setState(graph(6))
  controls.saveNow()
  await Bun.sleep(0)
  useScene.temporal.getState().undo()
  if (action === 'pagehide') window.dispatchEvent(new Event('pagehide'))
  else controls.saveNow()
  await Bun.sleep(0)
  expect(writes).toEqual([6, 4])
  expect(statuses).not.toContain('error')
})

test('matching small graphs without an undo remain protected', async () => {
  const { writes, controls, statuses } = await mount(4)
  useScene.setState(graph(6))
  controls.saveNow()
  await Bun.sleep(0)
  useScene.setState(graph(4))
  controls.saveNow()
  expect(writes).toEqual([6])
  expect(statuses.at(-1)).toBe('error')
})

test.each([
  'single',
  'batch',
  'two owners',
] as const)('autosave keeps an intentional owner deletion through undo, redo and exit (%s)', async (implementation) => {
  const restore = nodeRegistry._snapshot()
  try {
    nodeRegistry._reset()
    registerNode({
      kind: 'column',
      schemaVersion: 1,
      schema: ColumnNode,
      category: 'structure',
      defaults: () => ({}),
      capabilities: {},
      extensions: {
        [ATTACHMENT_LIFECYCLE_EXTENSION]: {
          owner: (n: ColumnNode) => {
            if (n.id.endsWith('_2')) return 'column_autosave_1'
            if (n.id.endsWith('_4')) return 'column_autosave_3'
          },
          detach: () => undefined,
        },
      },
    })
    const count = implementation === 'two owners' ? 8 : 6
    const { writes, controls, statuses } = await mount(count)
    if (implementation === 'two owners')
      useScene.getState().deleteNodes(['column_autosave_1', 'column_autosave_3'])
    else if (implementation === 'batch')
      useScene.getState().applyNodeChanges({ delete: ['column_autosave_1'] })
    else useScene.getState().deleteNode('column_autosave_1')
    expect(Object.keys(useScene.getState().nodes)).toHaveLength(4)
    controls.saveNow()
    await Bun.sleep(0)
    expect(writes).toEqual([4])
    useScene.temporal.getState().undo()
    controls.saveNow()
    await Bun.sleep(0)
    expect(writes).toEqual([4, count])
    useScene.temporal.getState().redo()
    window.dispatchEvent(new Event('pagehide'))
    expect(writes).toEqual([4, count, 4])
    expect(statuses).not.toContain('error')
    useScene.temporal.getState().undo()
    controls.saveNow()
    await Bun.sleep(0)
    useScene.setState(graph(4))
    controls.saveNow()
    expect(statuses.at(-1)).toBe('error')
    expect(writes).toEqual([4, count, 4, count])
  } finally {
    restore()
  }
})

test('an unrelated two-object deletion cannot use the attachment exception', async () => {
  const { writes, controls, statuses } = await mount(6)
  useScene.getState().deleteNodes(['column_autosave_1', 'column_autosave_2'])
  controls.saveNow()
  expect(statuses.at(-1)).toBe('error')
  expect(writes).toEqual([])
})

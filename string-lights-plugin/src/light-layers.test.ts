import { Group, PerspectiveCamera, Raycaster, Vector2, type Intersection } from 'three'
import { afterEach, beforeEach, expect, test } from 'bun:test'
import {
  type AnyNode,
  type AnyNodeId,
  BuildingNode,
  LevelNode,
  SiteNode,
  useScene,
} from '@pascal-app/core'
import {
  batchLighting,
  editGroup,
  followGroup,
  follows,
  layers,
  locked,
  lockLights,
  manageGroup,
  member,
  organize,
  selectedGroup,
} from './light-layers'
import { commitLights, updateLight } from './commands'
import { installedLights } from './installed'
import { StringLightNode, LightSettings } from './schema'
import { lightHitArea } from './light-pick'
import type { LightLayout } from './layout'

const original = useScene.getState()
const all = () => installedLights(useScene.getState().nodes).all
const site = SiteNode.parse({})
const building = BuildingNode.parse({ parentId: site.id })
const level = LevelNode.parse({ parentId: building.id })
function setup(n: number) {
  const fixtures = Array.from({ length: n }, (_, i) =>
    StringLightNode.parse({
      name: '灯串 ' + i,
      parentId: level.id,
      colors: [i % 2 ? '#ff0088' : '#112233'],
      points: [
        [0, 3, i],
        [1, 3, i],
      ],
      brightness: (i % 2) + 1,
      metadata: { keep: i },
      effect: 'steady',
    }),
  )
  const nodes = Object.fromEntries(
    [site, building, level, ...fixtures].map((l) => [l.id, l as unknown as AnyNode]),
  )
  useScene.setState({ nodes, rootNodeIds: [site.id], readOnly: false })
  useScene.temporal.getState().clear()
}
const frame = globalThis.requestAnimationFrame,
  cancel = globalThis.cancelAnimationFrame
beforeEach(() => {
  globalThis.requestAnimationFrame = () => 1
  globalThis.cancelAnimationFrame = () => {}
  setup(5)
})
afterEach(() => {
  globalThis.requestAnimationFrame = frame
  globalThis.cancelAnimationFrame = cancel
  useScene.setState(original)
  useScene.temporal.getState().clear()
})

test('a group writes only changed channels and preserves independent color across saves', () => {
  const [a, b] = all()
  const id = organize([a!, b!], { name: '屋檐' })!
  editGroup(id, 'color', { colors: ['#00ff00'] })
  editGroup(id, 'effect', { effect: 'waves', effectSpeed: 2 })
  updateLight(a!.id, { colors: ['#ff0000'] })
  editGroup(id, 'color', { colors: ['#123456'] })
  editGroup(id, 'effect', { effect: 'pulse', effectSpeed: 0.5 })
  const json = JSON.stringify(useScene.getState().nodes)
  useScene.setState({ nodes: JSON.parse(json) })
  expect(
    all()
      .slice(0, 2)
      .map((l) => [l.colors[0], l.brightness, l.effect]),
  ).toEqual([
    ['#ff0000', 1, 'pulse'],
    ['#123456', 2, 'pulse'],
  ])
  expect(follows(all()[0]!, 'effect')).toBe(true)
  expect(follows(all()[0]!, 'color')).toBe(false)
  followGroup(all()[0]!, 'color')
  expect(all()[0]!.colors).toEqual(['#123456'])
  editGroup(id, 'color', null)
  expect(all()[1]!.colors).toEqual(b!.colors)
  expect(all()[0]!.metadata.keep).toBe(0)
  expect(all()[2]!.effect).toBe('steady')
})
test('one batch undo restores 300 visible members and the layer state together', () => {
  setup(300)
  const id = organize(all(), { name: '全屋' })!
  const before = all().map((l) => l.colors)
  editGroup(id, 'color', { colors: ['#abcdef'] })
  expect(all().every((l) => l.colors[0] === '#abcdef')).toBe(true)
  useScene.temporal.getState().undo()
  expect(all().map((l) => l.colors)).toEqual(before)
  expect(layers().byId.get(id)?.links.color).toBeUndefined()
  useScene.temporal.getState().redo()
  const subset = all().filter((_, i) => i % 2)
  expect(selectedGroup(subset, id, layers())).toBeUndefined()
  batchLighting(subset, { colors: ['#990088'] })
  editGroup(id, 'color', { colors: ['#123123'] })
  expect(all().filter((l) => l.colors[0] === '#990088')).toHaveLength(150)
  editGroup(id, 'color', {}, true)
  expect(all().every((l) => l.colors[0] === '#123123')).toBe(true)
  batchLighting(all(), { colors: ['#efefef'] })
  expect(layers().byId.get(id)?.links.color?.colors[0]).toBe('#efefef')
  expect(all().every((l) => follows(l, 'color'))).toBe(true)
})
test('empty group, new installs, locking, moving, renaming and dissolving retain appearance and ownership', () => {
  const id = organize([], { name: '本次' })!
  const l = commitLights(
    [
      {
        data: LightSettings.parse({
          points: [
            [0, 2, 0],
            [2, 2, 0],
          ],
        }),
        parentId: level.id,
      },
    ],
    layers().byId.get(id),
  )[0]!
  expect(member(l).id).toBe(id)
  editGroup(id, 'brightness', { brightness: 3 })
  organize([all()[1]!], { id })
  lockLights([all()[1]!], true)
  editGroup(id, 'brightness', { brightness: 4 })
  expect(all()[1]!.brightness).toBe(3)
  expect(locked(all()[1]!)).toBe(true)
  expect(() => updateLight(all()[1]!.id, { brightness: 2 })).toThrow()
  lockLights([all()[1]!], false)
  manageGroup(id, { name: '门廊' })
  expect(layers().groups[0]?.name).toBe('门廊')
  manageGroup(id, 'dissolve')
  const row = useScene.getState().nodes[l.id as AnyNodeId] as unknown as StringLightNode
  expect(row.brightness).toBe(4)
  expect(row.parentId).toBe(level.id)
  expect(member(row).id).toBeUndefined()
  expect(layers().groups).toHaveLength(0)
})
test('two newly placed lines can share group effects while keeping a draft color edit', () => {
  const id = organize([all()[0]!], { name: '门前灯帘' })!
  editGroup(id, 'color', { colors: ['#ff3030', '#ffffff'], colorRule: 'sequence' })
  editGroup(id, 'effect', { effect: 'twinkle', effectSpeed: 0.8 })
  const group = layers().byId.get(id)!
  const rows = [0, 1].map((z) => ({
    parentId: level.id,
    data: LightSettings.parse({
      points: [
        [0, 2, z],
        [3, 2, z],
      ],
      ...group.links.color,
      ...group.links.effect,
      ...(z ? { colors: ['#56baff'], colorRule: 'uniform' } : {}),
    }),
  }))
  const [linked, independent] = commitLights(rows, group)
  expect(follows(linked!, 'color')).toBe(true)
  expect(follows(independent!, 'color')).toBe(false)
  expect(follows(independent!, 'effect')).toBe(true)
  editGroup(id, 'effect', { effect: 'waves' })
  editGroup(id, 'color', { colors: ['#ff8800'] })
  expect(
    layers()
      .members.get(id)!
      .map((l) => [l.colors[0], l.effect]),
  ).toEqual([
    ['#ff8800', 'waves'],
    ['#ff8800', 'waves'],
    ['#56baff', 'waves'],
  ])
})

test('wire selection follows pixel distance and leaves open gaps, occluded parents and empty interiors out', () => {
  const root = new Group(),
    camera = new PerspectiveCamera(50, 1, 0.1, 100)
  const layout = {
    runs: [
      [
        [-1, 0, -5],
        [1, 0, -5],
      ],
    ],
    bulbs: [{ position: [0, 1, -5], mount: [0, 1, -5] }],
  } as unknown as LightLayout
  root.raycast = lightHitArea(layout, true, () => 1000)
  const hit = (y: number) => {
    const ray = new Raycaster(),
      hits: Intersection[] = []
    ray.setFromCamera(new Vector2(0, y), camera)
    root.raycast(ray, hits)
    return hits.length
  }
  expect(hit(0.008)).toBe(1)
  expect(hit(0.018)).toBe(0)
  expect(hit(0.24)).toBe(0)
  expect(hit(1 / (5 * Math.tan((25 * Math.PI) / 180)))).toBe(1)
  root.visible = false
  expect(hit(0)).toBe(0)
})

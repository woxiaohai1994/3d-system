import { expect, test } from 'bun:test'
import { ItemNode, LevelNode, sceneRegistry, useScene } from '@pascal-app/core'
import { MAX_GUIDE_POINTS, readDecorationGuide } from '@pascal-app/core/schema'
import { Group, Mesh, TubeGeometry } from 'three'
import { buildLightGeometry } from './geometry'
import { makeLayout } from './layout'
import { prepareHost } from './quick-install'
import { mountKind } from './quick-layout'
import { LightSettings, type Vec3 } from './schema'
import { useLightDraft } from './store'

const points: Vec3[] = [
  [0, 1, 0],
  [0.5, 1, 0],
  [0.5, 1, 1],
]
const marker = (value: unknown) => ({
  name: 'OAK_LIGHTS',
  userData: { oakLights: JSON.stringify(value) },
})

test('only an authored root guide counts, with distinct missing and invalid results', () => {
  const loop = { mode: 'loop' as const, points }
  expect(readDecorationGuide([marker(loop)])).toEqual(loop)
  expect(readDecorationGuide([{ ...marker(loop), name: 'ordinary' }])).toBeUndefined()
  expect(readDecorationGuide([{ name: 'OAK_LIGHTS', userData: { oakLights: '{' } }])).toBeNull()
  for (const bad of [
    { mode: 'path', points: points.slice(0, 1) },
    { mode: 'loop', points: [...points, points[0]] },
    { mode: 'points', points: [...points, points[0]] },
    { mode: 'path', points: Array.from({ length: MAX_GUIDE_POINTS + 1 }, (_, i) => [i, 0, 0]) },
  ])
    expect(readDecorationGuide([marker(bad)])).toBeNull()
})

for (const mode of ['loop', 'path', 'points'] as const) {
  test(`imported ${mode} guide keeps local anchors and maps mounts into the transformed level`, () => {
    const before = useScene.getState()
    const draft = useLightDraft.getState()
    const level = LevelNode.parse({ level: 1 })
    const host = ItemNode.parse({
      parentId: level.id,
      asset: { id: 'prop', name: 'Prop', category: 'decor', thumbnail: '', src: '/prop.glb' },
    })
    const root = new Group(),
      model = new Group()
    root.position.set(-6, 3, 15)
    root.rotation.y = 0.7
    root.add(model)
    model.position.set(5, 2, 8)
    model.rotation.y = Math.PI / 2
    model.scale.set(2, 1, 3)
    sceneRegistry.nodes.set(level.id, root)
    sceneRegistry.nodes.set(host.id, model)
    try {
      expect(mountKind(host)).toBeUndefined()
      model.userData.decorationGuide = readDecorationGuide([marker({ mode, points })])
      expect(mountKind(host)).toBe('rim')
      const nodes = { [level.id]: level, [host.id]: host }
      useScene.setState({ nodes })
      useLightDraft.setState({
        settings: LightSettings.parse({ spacing: 0.25, spanKinds: ['sag'], quickMount: 'wall' }),
        automatic: null,
      })
      const preview = prepareHost(
        host.id,
        'outline',
        undefined,
        undefined,
        undefined,
        undefined,
        level.id,
      )
      expect(useLightDraft.getState().automatic).toBeNull()
      preview.apply()
      const { automatic, settings } = useLightDraft.getState()
      expect(automatic).toBe(host.id)
      expect(settings.quickMount).toBeUndefined()
      expect(settings.surfaceTargets).toEqual([host.id])
      expect(settings.anchors.map((a) => a.localPosition)).toEqual(points)
      expect(settings.anchors.map((a) => a.referencePosition)).toEqual(settings.points)
      const expected = [
        [5, 3, 8],
        [5, 3, 7],
        [8, 3, 7],
      ]
      const rounded = (p: Vec3) => p.map((n) => Number(n.toFixed(6)))
      expect(settings.points.map(rounded)).toEqual(expected)
      expect(settings.closed).toBe(mode === 'loop')
      expect(settings.cableVisible).toBe(mode !== 'points')
      const layout = makeLayout(settings, nodes)
      if (mode === 'points') {
        expect(layout.bulbs.map((b) => rounded(b.position))).toEqual(expected)
        const geometry = buildLightGeometry(settings)
        try {
          let wires = 0
          geometry.group.traverse((o) => {
            if (o instanceof Mesh && o.geometry instanceof TubeGeometry) wires++
          })
          expect(wires).toBe(0)
        } finally {
          geometry.dispose()
        }
      } else {
        expect(layout.length).toBeCloseTo(mode === 'loop' ? 4 + Math.sqrt(10) : 4)
        expect(layout.bulbs.length).toBeGreaterThan(points.length)
      }
    } finally {
      sceneRegistry.nodes.delete(level.id)
      sceneRegistry.nodes.delete(host.id)
      useScene.setState(before)
      useLightDraft.setState(draft, true)
    }
  })
}

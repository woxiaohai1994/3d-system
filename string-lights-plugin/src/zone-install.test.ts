// Load Three before the editor's rendering bridge.
import 'three'
import { expect, test } from 'bun:test'
import {
  type AnyNode,
  type AnyNodeId,
  BuildingNode,
  ItemNode,
  LevelNode,
  useScene,
} from '@pascal-app/core'
import { useEditor, useInteractionScope, useSidebarStore } from '@pascal-app/editor'
import { useViewer } from '@pascal-app/viewer'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createLightNode, updateLight } from './commands'
import { useLayerView } from './light-layers'
import { editAllLines, selectLine } from './placed-edit'
import { ALL_LINES, placedRows } from './install-plan'
import { finishLightDrawing } from './drawing-session'
import { startHostInstall } from './host-install'
import { installedLights } from './installed'
import { makeLayout } from './layout'
import { ProductGrid, productPatch, products } from './products'
import { changeDraftProduct } from './quick-install'
import { LightSettings, StringLightNode } from './schema'
import { useLightDraft } from './store'
import { useSupportSelection } from './support-selection'
import { InstallParameters } from './quick-panel'
import { ZoneButtons } from './zone-controls'
import { previewZone } from './zone-install'

// Load the editor's tree schema in Bun without pulling its WebP inspector UI into tsc.
const { TreeNode } = import.meta.require('@pascal-app/plugin-trees')
const lightZones = [
  {
    id: 'stem',
    label: '树干',
    rule: 'wrap',
    origin: [0, 0.1, 0],
    radius: 0.2,
    height: 2,
    turns: 8,
  },
  {
    id: 'canopy',
    label: '树冠',
    rule: 'scatter',
    origin: [0, 2, 0],
    region: [3, 2, 3],
    count: 100,
  },
  {
    id: 'edge',
    label: '沿边',
    rule: 'attach',
    points: [
      [0, 1, 0],
      [2, 1, 0],
    ],
  },
  {
    id: 'clips',
    label: '上檐',
    rule: 'clip',
    points: [
      [0, 1, 0],
      [2, 1, 0],
    ],
  },
  {
    id: 'floor',
    label: '地面',
    rule: 'stake',
    points: [
      [0, 0, 0],
      [2, 0, 0],
    ],
  },
]

function inScene(run: (hostId: string) => void, tree = false) {
  const scene = useScene.getState(),
    draft = useLightDraft.getState(),
    viewer = useViewer.getState(),
    editor = useEditor.getState(),
    scope = useInteractionScope.getState(),
    sidebar = useSidebarStore.getState(),
    view = useLayerView.getState(),
    support = useSupportSelection.getState()
  const building = BuildingNode.parse({}),
    level = LevelNode.parse({ parentId: building.id, level: 0 })
  const placed = {
    parentId: level.id,
    metadata: { lightZones },
    position: [3, 0, 4],
  }
  const host = tree
    ? (TreeNode.parse({ ...placed, height: 4, preset: 'oak' }) as AnyNode)
    : ItemNode.parse({
        ...placed,
        asset: { id: 'prop', name: 'Prop', category: 'decor', thumbnail: '', src: '/prop.glb' },
      })
  const { requestAnimationFrame: raf, cancelAnimationFrame: caf } = globalThis
  let flush: FrameRequestCallback | undefined
  try {
    globalThis.requestAnimationFrame = (fn) => {
      flush = fn
      return 1
    }
    globalThis.cancelAnimationFrame = () => {
      flush = undefined
    }
    useScene.setState({
      nodes: { [building.id]: building, [level.id]: level, [host.id]: host },
      readOnly: false,
    })
    viewer.setSelection({ buildingId: building.id, levelId: level.id, selectedIds: [host.id] })
    scope.end()
    useEditor.setState({ tool: null })
    useLightDraft.setState({ settings: LightSettings.parse({ fixture: 'clip' }) })
    run(host.id)
  } finally {
    flush?.(0)
    globalThis.requestAnimationFrame = raf
    globalThis.cancelAnimationFrame = caf
    useScene.setState(scene)
    useScene.temporal.getState().clear()
    useEditor.setState(editor)
    useViewer.setState(viewer)
    useInteractionScope.setState(scope)
    useSidebarStore.setState(sidebar)
    useLightDraft.setState(draft, true)
    useLayerView.setState(view, true)
    useSupportSelection.setState(support)
  }
}

for (const tree of [false, true]) {
  test((tree ? 'tree' : 'item') + ' zones preview, commit and edit independently', () =>
    inScene((host) => {
      startHostInstall(host, 'stem')
      const draft = useLightDraft.getState
      expect(draft().settings).toMatchObject({
        mode: 'wrap',
        fixture: 'strand',
        turns: 8,
        lightZone: { id: 'stem' },
      })
      previewZone(host, 'canopy')
      expect(draft().settings).toMatchObject({
        mode: 'scatter',
        count: 100,
        distribution: 'count',
        lightZone: { id: 'canopy' },
      })
      changeDraftProduct(productPatch(draft().settings, products[3]))
      expect(draft().settings.distribution).toBe('count')
      expect(() => changeDraftProduct({ fixture: 'stake' })).toThrow('兼容')
      expect(finishLightDrawing(), draft().error).toBe(true)
      expect(draft().settings.lightZone).toBeUndefined()
      expect(draft().settings.mode).toBe('path')
      startHostInstall(host, 'stem')
      expect(finishLightDrawing(), draft().error).toBe(true)
      const onHost = () => installedLights(useScene.getState().nodes).byHost.get(host)!
      expect(onHost()).toHaveLength(2)
      const crown = onHost().find((n) => n.lightZone?.id === 'canopy')!
      const trunk = onHost().find((n) => n.lightZone?.id === 'stem')!
      startHostInstall(host, 'stem')
      expect(
        placedRows(draft().install!)
          .map(({ key }) => key)
          .sort(),
      ).toEqual([crown.id, trunk.id].sort())
      selectLine(ALL_LINES)
      editAllLines(() => ({ brightness: 0.54 }))
      expect(finishLightDrawing(), draft().error).toBe(true)
      expect(onHost().map((n) => n.brightness)).toEqual([0.54, 0.54])
      expect(onHost().find((n) => n.id === crown.id)?.scatterAttachment).toEqual(
        crown.scatterAttachment,
      )
      expect(crown.count).toBe(100)
      expect(trunk.turns).toBe(8)
      expect(crown.scatterAttachment?.nodeId).toBe(host)
      expect(() => updateLight(crown.id, { fixture: 'stake' })).toThrow('兼容')
      expect(() => updateLight(trunk.id, { mode: 'scatter' })).toThrow('兼容')
      expect(() => createLightNode({ ...crown, fixture: 'icicle' }, crown.parentId!)).toThrow(
        '兼容',
      )
      expect(StringLightNode.parse(JSON.parse(JSON.stringify(crown))).lightZone).toEqual(
        crown.lightZone,
      )
      const moreTurns = updateLight(trunk.id, { turns: 12, colors: ['#ff0000'], effect: 'pulse' })
      expect(makeLayout(moreTurns).bulbs.length).toBeGreaterThan(makeLayout(trunk).bulbs.length)
      expect(onHost().find((n) => n.id === crown.id)).toEqual({ ...crown, brightness: 0.54 })
      const denser = updateLight(crown.id, { count: 130 })
      expect(makeLayout(denser).bulbs).toHaveLength(130)
      expect(onHost().find((n) => n.id === trunk.id)).toMatchObject({
        turns: 12,
        colors: ['#ff0000'],
        effect: 'pulse',
      })
    }, tree),
  )
}
test('authored route zones select compatible fixtures without carrying over the previous guide', () =>
  inScene((host) => {
    startHostInstall(host, 'floor')
    const draft = useLightDraft.getState
    expect(draft().settings.fixture).toBe('stake')
    previewZone(host, 'clips')
    expect(draft().settings.fixture).toBe('clip')
    previewZone(host, 'edge')
    expect(draft().settings.fixture).toBe('strand')
    changeDraftProduct({ fixture: 'icicle' })
    expect(draft().settings.lightZone?.rule).toBe('attach')
    expect(draft().settings.points).toEqual([
      [3, 1, 4],
      [5, 1, 4],
    ])
    expect(finishLightDrawing(), draft().error).toBe(true)
    expect(installedLights(useScene.getState().nodes).byHost.get(host)?.[0]?.fixture).toBe('icicle')
  }))

test('zone UI shows declared labels and offers only compatible products', () =>
  inScene((host) => {
    startHostInstall(host, 'stem')
    const getValue = () => useLightDraft.getState().settings
    const grid = () =>
      renderToStaticMarkup(createElement(ProductGrid, { value: getValue(), change() {} }))
    const buttons = renderToStaticMarkup(
      createElement(ZoneButtons, {
        host: useScene.getState().nodes[host as AnyNodeId]!,
        current: getValue().lightZone,
        onError() {},
      }),
    )
    for (const zone of lightZones) {
      expect(buttons).toContain(`data-install-zone="${zone.id}"`)
      expect(buttons).toContain(zone.label)
    }
    const controls = (tab: 'shape' | 'product') =>
      renderToStaticMarkup(createElement(InstallParameters, { tab, value: getValue(), apply() {} }))
    expect(controls('shape')).toMatch(/圈数|Turns/)
    expect(controls('product')).not.toMatch(/圈数|Turns/)
    expect(grid()).toContain('data-head="mini"')
    expect(grid()).not.toContain('data-product="c9clip"')
    previewZone(host, 'canopy')
    expect(controls('product')).toMatch(/密度|Density/)
    expect(controls('shape')).not.toContain('type="range"')
    expect(grid()).not.toContain('data-product="miniicicle"')
    for (const zone of ['clips', 'floor']) {
      previewZone(host, zone)
      expect(grid()).toContain('data-head="c9"')
      expect(grid().match(/data-head=/g)).toHaveLength(1)
      expect(controls('shape') + controls('product')).not.toMatch(/灯数|颗数|Bulb count|<select/)
    }
  }))

test('finishing edit all keeps the same selection and tab across saved and newly committed rows', () =>
  inScene((host) => {
    startHostInstall(host, 'edge')
    expect(finishLightDrawing()).toBeTrue()
    const saved = installedLights(useScene.getState().nodes).byHost.get(host)![0]!
    startHostInstall(host, 'edge')
    const d = useLightDraft.getState()
    const row = {
      id: host,
      key: saved.id,
      levelId: saved.parentId!,
      settings: d.settings,
      label: '',
    }
    useLightDraft.setState({
      install: { ...d.install!, existing: { [saved.id]: row }, lines: [{ ...row, key: 'new' }] },
    })
    useLayerView.setState({ review: ALL_LINES, lastStrand: 0, tab: 'product' })
    expect(finishLightDrawing(), useLightDraft.getState().error).toBeTrue()
    const ids = useViewer.getState().selection.selectedIds
    expect(ids).toHaveLength(2)
    expect(ids[0]).toBe(saved.id)
    expect(ids[1]).not.toBe(saved.id)
    expect(useLayerView.getState().lastStrand).toBe(ids[1]!)
    expect(useLayerView.getState().tab).toBe('product')
  }))

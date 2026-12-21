import { type AnyNodeId, emitter, type NodeEvent, resolveLevelId, useScene } from '@pascal-app/core'
import { useEditor, useInteractionScope, useSidebarStore } from '@pascal-app/editor'
import { useViewer } from '@pascal-app/viewer'
import { buildingFor } from './groups'
import { setDraft, useLightDraft } from './store'
import { hostForSelection, installedLights } from './installed'
import { layers, layerOf, locked, manageGroup, organize, useLayerView } from './light-layers'
import { isStringLight, LIGHT_KIND, PLUGIN_ID, type StringLightNode as Light } from './schema'

export function showLayers(open = true) {
  useLayerView.setState({ open })
  useEditor.getState().setActiveSidebarPanel(PLUGIN_ID + ':panel')
  useSidebarStore.getState().setIsCollapsed(false)
}
export function selectLights(
  lights: readonly Light[],
  group = '',
  append = false,
  prior?: readonly string[],
) {
  if (
    useInteractionScope.getState().scope.kind !== 'idle' ||
    useEditor.getState().tool === LIGHT_KIND
  )
    return
  const { nodes } = useScene.getState(),
    v = useViewer.getState()
  const ids = new Set<string>(
    append
      ? (prior ?? v.selection.selectedIds).filter((id) => isStringLight(nodes[id as AnyNodeId]))
      : [],
  )
  const remove = lights.every((l) => ids.has(l.id))
  for (const l of lights) remove ? ids.delete(l.id) : ids.add(l.id)
  const first = lights[0]
  const level = first
    ? nodes[resolveLevelId(nodes[first.id as AnyNodeId]!, nodes) as AnyNodeId]
    : null
  const buildingId = level ? (buildingFor(nodes, level.parentId)?.id ?? null) : null
  const switchLevel =
    level?.type === 'level' &&
    (level.id !== v.selection.levelId || buildingId !== v.selection.buildingId)
  v.setHoveredId(null)
  v.setSelection({
    ...(switchLevel && { buildingId, levelId: level.id }),
    selectedIds: [...ids] as AnyNodeId[],
  })
  useLayerView.setState({ group: append ? '' : group, ...(!append && { multi: false }) })
}
export function selectGroup(id: string) {
  selectLights(layers().members.get(id) ?? [], id)
}
export function sameHead(l: Light) {
  return l.asset?.src ?? l.bulbHead
}
export function related(rows: readonly Light[], by: 'head' | 'host' | 'all') {
  const index = installedLights(useScene.getState().nodes)
  if (by === 'all') return index.all
  if (by === 'head') {
    const wanted = new Set(rows.map(sameHead))
    return index.all.filter((l) => wanted.has(sameHead(l)))
  }
  const hostId = hostForSelection(
    index,
    rows.map((l) => l.id),
    useLayerView.getState().hostId,
  )
  if (hostId) return index.byHost.get(hostId)!
  const targets = new Set<Light>()
  for (const l of rows)
    for (const host of index.hosts.get(l.id) ?? [])
      for (const row of index.byHost.get(host.id) ?? []) targets.add(row)
  return [...targets]
}
export function setDestination(id: string) {
  const g = layers().byId.get(id)
  if (g?.locked) return
  useLayerView.setState({ destination: g?.id ?? '' })
  if (!g) return
  const patch = { ...g.links.color, ...g.links.brightness, ...g.links.effect }
  setDraft(patch)
  const cfg = useLightDraft.getState().install
  if (cfg?.lines)
    useLightDraft.setState({
      install: {
        ...cfg,
        lines: cfg.lines.map((row) =>
          row.settings ? { ...row, settings: { ...row.settings, ...patch } } : row,
        ),
      },
    })
}
export function beginGroupInstall(id: string) {
  setDestination(id)
  useLayerView.setState({ group: '', solo: null, multi: false })
  useViewer.getState().setSelection({ selectedIds: [] })
  showLayers(false)
}
export function groupSelection(action: 'group' | 'ungroup') {
  const { nodes, readOnly } = useScene.getState()
  if (readOnly) return false
  const ids = useViewer.getState().selection.selectedIds
  const rows = installedLights(nodes).all.filter((l) => ids.includes(l.id) && !locked(l))
  if (!rows.length) return false
  if (action === 'group') {
    showLayers()
    useLayerView.setState({ requestGroup: true })
  } else {
    const g = layerOf(rows[0]!)
    if (
      g &&
      layers().members.get(g.id)?.length === rows.length &&
      rows.every((l) => layerOf(l) === g)
    )
      manageGroup(g.id, 'dissolve')
    else if (rows.some((l) => layerOf(l))) organize(rows, {})
    else return false
    selectLights(rows)
  }
  return true
}
export function observeLayerSelection() {
  let before: readonly string[] = []
  const down = (e: NodeEvent) => {
    if (isStringLight(e.node)) before = useViewer.getState().selection.selectedIds
  }
  const pick = (e: NodeEvent) => {
    const l: unknown = e.node
    if (!isStringLight(l) || useEditor.getState().tool === LIGHT_KIND) return
    const multi = useLayerView.getState().multi
    const ids = before
    queueMicrotask(() => {
      if (useEditor.getState().mode !== 'select') return
      if (multi) selectLights([l], '', true, ids)
      else useLayerView.setState({ group: '' })
    })
  }
  emitter.on('node:pointerdown', down)
  emitter.on('node:click', pick)
  const off = useViewer.subscribe((state, prev) => {
    const ids = state.selection.selectedIds
    if (ids === prev.selection.selectedIds) return
    const { solo, group, paused, multi, hostId } = useLayerView.getState()
    const first = ids[0]
    if (
      first &&
      ids.length === 1 &&
      !isStringLight(useScene.getState().nodes[first as AnyNodeId])
    ) {
      if (hostId !== first) useLayerView.setState({ hostId: first })
    } else if (first && ids.length === 1) {
      useLayerView.setState({ lastStrand: first })
    } else if (!first && hostId) useLayerView.setState({ hostId: '' })
    if (solo || group || paused || multi) {
      const all = ids.filter((id) => isStringLight(useScene.getState().nodes[id as AnyNodeId]))
      useLayerView.setState({
        group: '',
        solo: solo && all.length ? new Set(all) : null,
        ...(!all.length && { paused: false, multi: false }),
      })
    }
  })
  const stop = useEditor.subscribe((s, p) => {
    if (p.tool === LIGHT_KIND && s.tool !== LIGHT_KIND)
      useLayerView.setState({ destination: '', review: -1, hoverLine: -1 })
    if (s.tool === LIGHT_KIND && p.tool !== LIGHT_KIND)
      useLayerView.setState({ solo: null, multi: false, review: -1, hoverLine: -1 })
    if (
      p.activeSidebarPanel === PLUGIN_ID + ':panel' &&
      s.activeSidebarPanel !== p.activeSidebarPanel
    )
      useLayerView.setState({
        destination: '',
        multi: false,
        solo: null,
        paused: false,
        open: false,
        requestGroup: false,
      })
  })
  return () => {
    off()
    stop()
    emitter.off('node:pointerdown', down)
    emitter.off('node:click', pick)
    useLayerView.setState(useLayerView.getInitialState())
  }
}

import { type AnyNodeId, useScene } from '@pascal-app/core'
import { useEditor, useSidebarStore } from '@pascal-app/editor'
import { useViewer } from '@pascal-app/viewer'
import { installationGroup, useLayerView } from './light-layers'
import { neededSupports } from './canopy'
import {
  type InstallRow,
  ALL_LINES,
  isReviewing,
  placedLineIndex,
  samePath,
  changedRows,
  frameLine,
  choosePart,
  finishPlacedOnly,
  installationRows,
} from './install-plan'
import { assertLightLayout } from './placement-check'
import { createLightNode, commitLights, commitLight, updateLight } from './commands'
import { draftPath, endLightPath, undoLightPoint, prepareExtension } from './drafting'
import { frameRange } from './frame-guide'
import { frameInstallation } from './install-view'
import { previewHost } from './quick-install'
import { LIGHT_KIND, PLUGIN_ID, parseLightSettings, type StringLightNode } from './schema'
import { followsFace, type QuickMode, setDraft, useLightDraft } from './store'
import { currentSupportPath } from './support-edit'
import { useSupportSelection } from './support-selection'

export function beginLightDrawing(
  targets?: string[],
  quick: QuickMode = 'sag',
  source?: StringLightNode,
) {
  const { levelId, buildingId } = useViewer.getState().selection
  if (!levelId || useScene.getState().readOnly) throw new Error('请先选择可编辑的楼层。')
  endLightPath()
  useLightDraft.setState({ quick, guideOnly: !!targets?.length, lockedView: true })
  if (source) {
    const live = currentSupportPath(source)
    if (quick === 'auto' && targets?.[0]) {
      useLightDraft.setState({ nodeId: source.id, settings: parseLightSettings(live) })
      try {
        previewHost(
          targets[0],
          live.quickMount === 'window' || live.quickMount === 'door' ? frameRange(live) : 'outline',
        )
      } catch (e) {
        endLightPath()
        throw e
      }
    } else if (
      quick === 'auto' &&
      (live.foliage ||
        live.quickMount === 'rim' ||
        live.quickMount === 'fence' ||
        live.quickMount === 'gazebo' ||
        ((live.quickMount === 'eave' || live.quickMount === 'wall') && live.boundary)) &&
      live.surfaceTargets[0]
    ) {
      useLightDraft.setState({
        nodeId: source.id,
        points: live.points,
        anchors: live.anchors,
        automatic: live.surfaceTargets[0],
        settings: parseLightSettings(live),
      })
    } else {
      try {
        useLightDraft.setState({
          nodeId: source.id,
          ...prepareExtension(
            live,
            quick === 'auto' ? 'straight' : quick,
            live.quickMount ? (live.surfaceTargets[0] ?? null) : null,
          ),
        })
      } catch (error) {
        endLightPath()
        throw error
      }
    }
  } else
    setDraft({
      surfaceSnap: true,
      surfaceTargets: targets ?? [],
      mode: 'path',
      curve: quick === 'auto' ? 'straight' : quick,
    })
  useViewer.getState().setSelection({ selectedIds: [] })
  useEditor.getState().setPhase('furnish')
  if (levelId !== useViewer.getState().selection.levelId)
    useViewer.getState().setSelection({ buildingId, levelId, selectedIds: [] })
  if (source) {
    useEditor.getState().setActiveSidebarPanel(PLUGIN_ID + ':panel')
    useSidebarStore.getState().setIsCollapsed(false)
  }
  useEditor.getState().setTool(LIGHT_KIND as never)
  const host = useLightDraft.getState().automatic
  if (source && host && !targets?.length)
    frameInstallation(
      host,
      undefined,
      (source.quickMount === 'eave' || source.quickMount === 'wall') &&
        source.closed &&
        source.fixture !== 'icicle' &&
        source.fixture !== 'curtain'
        ? 'top'
        : source.quickMount === 'gazebo' || source.quickMount === 'eave'
          ? 'perspective'
          : 'front',
    )
}
export function exitLightDrawing(id?: string | string[]) {
  const view = useLightDraft.getState().install?.previousView
  endLightPath()
  useLayerView.setState({ destination: '', group: '' })
  useEditor.getState().setTool(null)
  if (view === '2d') useEditor.getState().setViewMode('2d')
  if (id)
    useViewer
      .getState()
      .setSelection({ selectedIds: (Array.isArray(id) ? id : [id]) as AnyNodeId[] })
}
function currentRows(draft: ReturnType<typeof useLightDraft.getState>): InstallRow[] {
  const cfg = draft.install
  if (!cfg || draft.nodeId) return []
  if (draft.automatic) return installationRows(draft, useScene.getState().nodes)
  const levelId = useViewer.getState().selection.levelId
  const id = cfg.selected[0]
  if (!levelId || !id || draft.points.length < 2) return []
  return [{ id, key: id, label: '', levelId, settings: draftPath(draft) }]
}

export function placeLightLine() {
  const draft = useLightDraft.getState()
  const cfg = draft.install
  if (!cfg || draft.nodeId || (!cfg.manual && !followsFace(draft) && !frameLine(draft)))
    return finishLightDrawing()
  const row = currentRows(draft)[0]
  if (!row?.settings) return false
  try {
    const lines = cfg.lines ?? []
    const data = row.settings
    // A large bulb can offset the cable beyond the screen pick radius.
    // A repeat click on its mounting surface still selects the same run.
    const index = placedLineIndex(draft)
    if (followsFace(draft)) {
      const review =
        index >= 0
          ? index
          : Object.values(cfg.existing ?? {}).find(
              ({ settings: n }) =>
                n &&
                n.position.every((v, i) => v === data.position[i]) &&
                n.rotation.every((v, i) => v === data.rotation[i]) &&
                samePath(n, data),
            )?.key
      if (review !== undefined) {
        useLayerView.setState({ review, lastStrand: review })
        useLightDraft.setState({
          install: { ...cfg, editingLine: false },
          points: [],
          anchors: [],
          issue: '',
          error: '',
        })
        return false
      }
    } else if (index >= 0) {
      if (cfg.manual === 'segment') choosePart()
      return false
    }
    const preview = createLightNode(data, row.levelId)
    assertLightLayout(preview)
    useLayerView.setState({ review: -1, hoverLine: -1 })
    useLightDraft.setState({
      install: {
        ...cfg,
        undoEdit: undefined,
        editingLine: false,
        lines: [...lines, { ...row, key: preview.id }],
      },
      ...(!frameLine(draft) && { points: [], anchors: [] }),
      error: '',
      issue: '',
      feedback: null,
    })
    if (cfg.manual) choosePart(undefined, false, cfg.manual === 'segment' ? undefined : cfg.manual)
    return true
  } catch (error) {
    useLightDraft.setState({ error: error instanceof Error ? error.message : String(error) })
    return false
  }
}

export function undoDrawingPoint() {
  const draft = useLightDraft.getState()
  if (draft.install?.manual === 'segment' && draft.points.length === 1) choosePart()
  else undoLightPoint()
}

export function undoPlacedLine() {
  const { install } = useLightDraft.getState()
  if (!install?.lines?.length) return
  useLayerView.setState({ review: -1, hoverLine: -1 })
  useLightDraft.setState({
    install: { ...install, editingLine: false, lines: install.lines.slice(0, -1) },
    ...(followsFace(useLightDraft.getState()) && { points: [], anchors: [] }),
    error: '',
    issue: '',
  })
}

export function finishLightDrawing() {
  if (useLightDraft.getState().showOriginal) return false
  const draft = useLightDraft.getState()
  const { settings, nodeId, points, extra } = draft
  const levelId = useViewer.getState().selection.levelId
  if (settings.canopy && points.length < neededSupports(settings.canopy)) {
    useLightDraft.setState({ error: '请先选好两条支撑边或汇聚点。' })
    return false
  }
  const lines = draft.install?.lines ?? []
  const { review, lastStrand } = useLayerView.getState()
  const onlyLines = finishPlacedOnly(draft, review)
  const edits = changedRows(draft.install)
  if (onlyLines && !lines.length && !edits.length) {
    useLightDraft.setState({ error: '请先在物品上单击放一条线。' })
    return false
  }
  if (!levelId || (!onlyLines && points.length < 2)) {
    useLightDraft.setState({ error: '请选择物体或再放一个挂点。' })
    return false
  }
  try {
    const input = draftPath(draft)
    const rows = onlyLines ? [] : currentRows(draft)
    const pending = onlyLines ? lines : [...lines, ...rows]
    const batch =
      edits.length || lines.length || rows.length > 1 || draft.install?.part || rows[0]?.reason
    const target = nodeId || (edits.length && !pending.length) ? undefined : installationGroup()
    const committed = batch
      ? commitLights(
          pending.flatMap((row) =>
            row.settings
              ? [{ data: row.settings, parentId: row.levelId, name: row.part?.label }]
              : [],
          ),
          target,
          edits,
        )
      : [
          nodeId
            ? updateLight(nodeId, input)
            : commitLight(
                input,
                levelId,
                undefined,
                extra && {
                  ...settings,
                  points: extra.points,
                  anchors: extra.anchors,
                  boundary: extra.boundary,
                },
                target,
              ),
        ]
    // The commit returns new nodes first (or only edited nodes for an edit-only
    // session). Keep the exact reviewed subset, including unchanged strands.
    if (onlyLines && isReviewing(draft.install, review)) {
      const resolve = (key: string | number) => (typeof key === 'string' ? key : committed[key]!.id)
      if (review === ALL_LINES) {
        if (typeof lastStrand === 'number' && lines[lastStrand])
          useLayerView.setState({ lastStrand: resolve(lastStrand) })
        exitLightDrawing([
          ...Object.keys(draft.install!.existing ?? {}),
          ...lines.map((_, i) => resolve(i)),
        ])
      } else {
        exitLightDrawing(resolve(review))
      }
      return true
    }
    const node = committed.at(lines.length ? -1 : 0)!
    if (node.parentId !== levelId)
      useViewer.getState().setSelection({ levelId: node.parentId as `level_${string}` })
    exitLightDrawing(node.id)
    useSupportSelection.getState().select(node.id, node.points.length - 1)
    return true
  } catch (error) {
    useLightDraft.setState({ error: error instanceof Error ? error.message : String(error) })
    return false
  }
}

import {
  type AnyNode,
  type AnyNodeId,
  emitter,
  getNodePluginId,
  type ItemNode,
  nodeRegistry,
  resolveLevelId,
  resolveSelectionProxyId,
  sceneRegistry,
  useScene,
} from '@pascal-app/core'
import { useViewer } from '@pascal-app/viewer'
import useEditor from '../store/use-editor'
import useInteractionScope from '../store/use-interaction-scope'
import { selectionEnabled } from './interaction/scope'
import { type EditorHostPanel, editorHostPanelRegistry } from './plugin-panels'
import { emitDeleteSFX } from './sfx-bus'

export type SelectionModifierKeys = {
  meta: boolean
  ctrl: boolean
  shift: boolean
  /** Alt alone: select one session-group member without expanding. */
  alt: boolean
}

export type NodeSelectionTarget = {
  phase: 'site' | 'structure' | 'furnish'
  structureLayer?: 'zones' | 'elements'
}

function panelTargetsVisibleLevels(editor: ReturnType<typeof useEditor.getState>): boolean {
  return (
    editor.viewMode !== '2d' &&
    !editor.isPreviewMode &&
    !editor.isFirstPersonMode &&
    !editor.isCaptureMode &&
    editorHostPanelRegistry.selectsVisibleLevels(
      editor.activeSidebarPanel,
      editor.workspaceMode,
      useScene.getState().installedPlugins,
    )
  )
}

/** One transition when a targeting panel opens. Its own running tool keeps the pointer. */
export function preparePanelTargetSelection(panel: EditorHostPanel): void {
  const editor = useEditor.getState()
  if (panel.id !== editor.activeSidebarPanel || !panelTargetsVisibleLevels(editor)) return
  const active = useInteractionScope.getState().scope
  const tool = editor.tool ?? (active.kind === 'drafting' ? active.tool : null)
  if (tool && panel.pluginId && getNodePluginId(tool) === panel.pluginId) return

  // A guarded draft exits only through armToolMode's beforeLeave check. Other
  // live tools restore their previews synchronously on the native cancel bus.
  const guarded = tool && nodeRegistry.get(tool)?.drafting?.beforeLeave
  if (active.kind !== 'idle' && !guarded) emitter.emit('tool:cancel')
  if (useEditor.getState().mode !== 'select') editor.armToolMode({ mode: 'select' })
  if (useEditor.getState().mode !== 'select') return
  if (active === useInteractionScope.getState().scope && active.kind !== 'idle') {
    if (active.kind === 'moving' || active.kind === 'placing') editor.setMovingNode(null)
    else useInteractionScope.getState().end()
  }
  if (editor.structureLayer === 'zones') editor.setStructureLayer('elements')
  if (editor.floorplanSelectionTool !== 'click') editor.setFloorplanSelectionTool('click')
}

/** Read the active panel at event time. No extra raycast or event subscriptions. */
export function isPickingVisibleLevelTarget(): boolean {
  const editor = useEditor.getState()
  return (
    editor.mode === 'select' &&
    selectionEnabled(useInteractionScope.getState().scope) &&
    panelTargetsVisibleLevels(editor)
  )
}

/** Hover and click must accept the same frontmost hit before propagation is stopped. */
export function isNodeOnSelectableLevel(
  node: AnyNode,
  pickingTarget = isPickingVisibleLevelTarget(),
): boolean {
  if (pickingTarget && node.visible === false) return false
  if (node.type === 'elevator') return true // Building scoped.
  const { selection, levelMode } = useViewer.getState()
  if (!selection.levelId) return true
  const nodes = useScene.getState().nodes
  const levelId = resolveLevelId(node, nodes)
  if (levelId === selection.levelId) return true
  // In solo mode the hidden floors above still cast shadows and may have visible=true.
  if (levelMode === 'solo' || levelId === 'default') return false
  if (!pickingTarget) {
    // Imported buildings can be beside an empty starter building. A plain
    // 3D click can enter a neighbouring building, never a hidden upper floor.
    const editor = useEditor.getState()
    const current = nodes[selection.levelId]
    const other = nodes[levelId as AnyNodeId]
    if (
      !current?.parentId || !other?.parentId || current.parentId === other.parentId ||
      node.visible === false || nodes[other.parentId as AnyNodeId]?.visible === false ||
      editor.mode !== 'select' || editor.viewMode === '2d' || editor.workspaceMode !== 'edit' ||
      editor.isPreviewMode || editor.isCaptureMode || editor.isFirstPersonMode ||
      !selectionEnabled(useInteractionScope.getState().scope)
    ) return false
  }
  return (
    nodes[levelId as AnyNodeId]?.visible !== false &&
    sceneRegistry.nodes.get(levelId)?.visible !== false
  )
}

export function emitCanvasNodeSelection(node: AnyNode): void {
  if (useEditor.getState().mode === 'delete') {
    const scene = useScene.getState()
    if (scene.readOnly) return

    emitDeleteSFX(node.type)
    scene.deleteNode(node.id as AnyNodeId)
    if (node.parentId) scene.dirtyNodes.add(node.parentId as AnyNodeId)
    useViewer.getState().setSelection({ selectedIds: [] })
    if (useViewer.getState().hoveredId === node.id) {
      useViewer.setState({ hoveredId: null })
    }
    return
  }

  emitter.emit('selection:canvas-node-click', node)
}

function shouldBypassSelectionProxy(node: AnyNode, target: AnyNode): boolean {
  if (node.id === target.id) return false
  // Kind-declared bypass (`def.selectionProxy.bypassDirectPick`): the kind
  // keeps a proxy for grouped affordances but wants a direct body click to
  // select the clicked node itself.
  return nodeRegistry.get(node.type)?.selectionProxy?.bypassDirectPick?.(node, target) ?? false
}

export function resolveCanvasSelectionNode({
  node,
  nodes,
  selectedIds,
}: {
  node: AnyNode
  nodes: Readonly<Record<string, AnyNode | undefined>>
  selectedIds: readonly string[]
}): AnyNode {
  const proxiedTarget = nodes[resolveSelectionProxyId(node, nodes)] ?? node
  let target = shouldBypassSelectionProxy(node, proxiedTarget) ? node : proxiedTarget
  const parentFrame = nodeRegistry.get(target.type)?.capabilities?.movable?.parentFrame
  if (parentFrame) {
    const parent = parentFrame.resolveParent(target, nodes as Readonly<Record<string, AnyNode>>)
    if (parent && selectedIds.length === 1 && selectedIds[0] === parent.id) {
      target = parent
    }
  }
  return target
}

export function isSelectionModifierActive(keys: SelectionModifierKeys): boolean {
  return keys.meta || keys.ctrl || keys.shift
}

export function selectionModifiersFromEvent(
  event?: {
    metaKey?: boolean
    ctrlKey?: boolean
    shiftKey?: boolean
    altKey?: boolean
    nativeEvent?: {
      metaKey?: boolean
      ctrlKey?: boolean
      shiftKey?: boolean
      altKey?: boolean
    }
  } | null,
  fallback?: Partial<SelectionModifierKeys>,
): SelectionModifierKeys {
  const fromEvent = (
    key: keyof SelectionModifierKeys,
    eventKey: 'metaKey' | 'ctrlKey' | 'shiftKey' | 'altKey',
  ) => {
    if (typeof event?.[eventKey] === 'boolean') return event[eventKey]
    if (typeof event?.nativeEvent?.[eventKey] === 'boolean') return event.nativeEvent[eventKey]
    return Boolean(fallback?.[key])
  }

  return {
    meta: fromEvent('meta', 'metaKey'),
    ctrl: fromEvent('ctrl', 'ctrlKey'),
    shift: fromEvent('shift', 'shiftKey'),
    alt: fromEvent('alt', 'altKey'),
  }
}

export function resolveSelectedIdsForNodeClick({
  baseSelectedIds,
  currentSelectedIds,
  modifierKeys,
  nodeId,
  expandIdsForNode,
}: {
  baseSelectedIds?: readonly string[]
  currentSelectedIds: readonly string[]
  modifierKeys: SelectionModifierKeys
  nodeId: string
  /** Session-group expand on plain click (not on modifier/Alt). */
  expandIdsForNode?: (nodeId: string) => string[] | null
}): string[] {
  if (isSelectionModifierActive(modifierKeys)) {
    const selectedIds = baseSelectedIds ?? currentSelectedIds
    if (selectedIds.includes(nodeId)) {
      return selectedIds.filter((id) => id !== nodeId)
    }
    return [...selectedIds, nodeId]
  }

  if (modifierKeys.alt) {
    return [nodeId]
  }

  const expanded = expandIdsForNode?.(nodeId)
  if (expanded && expanded.length > 1) return expanded
  return [nodeId]
}

export function shouldPreserveSelectedRoofHostTarget({
  node,
  selectedIds,
  armedRoofId,
}: {
  node: AnyNode
  selectedIds: readonly string[]
  armedRoofId: string | null
}): boolean {
  return (
    node.type === 'roof' &&
    armedRoofId === node.id &&
    selectedIds.length === 1 &&
    selectedIds[0] === node.id
  )
}

export function resolveNodeSelectionTarget(node: AnyNode): NodeSelectionTarget | null {
  if (node.type === 'building') {
    return { phase: 'site' }
  }

  if (node.type === 'zone') {
    return {
      phase: 'structure',
      structureLayer: 'zones',
    }
  }

  if (node.type === 'item') {
    const item = node as ItemNode
    if (item.asset.category === 'door' || item.asset.category === 'window') {
      return {
        phase: 'structure',
        structureLayer: 'elements',
      }
    }
    return { phase: 'furnish' }
  }

  if (
    node.type === 'wall' ||
    node.type === 'fence' ||
    node.type === 'column' ||
    node.type === 'elevator' ||
    node.type === 'slab' ||
    node.type === 'ceiling' ||
    node.type === 'roof' ||
    node.type === 'roof-segment' ||
    node.type === 'stair' ||
    node.type === 'stair-segment' ||
    node.type === 'spawn' ||
    node.type === 'window' ||
    node.type === 'door'
  ) {
    return {
      phase: 'structure',
      structureLayer: 'elements',
    }
  }

  const def = nodeRegistry.get(node.type)
  if (!def) return null

  if (def.category === 'furnish') {
    return { phase: 'furnish' }
  }

  return {
    phase: 'structure',
    structureLayer: 'elements',
  }
}

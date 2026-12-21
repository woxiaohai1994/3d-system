import type { FloorplanGeometry, NodeDefinition } from '@pascal-app/core'
import {
  ATTACHMENT_LIFECYCLE_EXTENSION,
  NODE_COPY_EXTENSION,
  NODE_REFERENCE_PATHS_EXTENSION,
  NODE_UPDATE_EXTENSION,
  type NodeReferencePaths,
  PLACEMENT_OBSTACLE_EXTENSION,
} from '@pascal-app/core'
import { CONTEXTUAL_HELP_NODE_EXTENSION_KEY } from '@pascal-app/editor'
import { lightAlignmentFootprint } from './alignment'
import { lightAttachments } from './attachment-lifecycle'
import { detachDeletedBlendSources } from './blend-commands'
import { lightCopy } from './copy'
import { pointAffordance } from './floorplan'
import { STRING_LIGHT_ICON } from './icon'
import { groupSelection } from './layer-selection'
import { locked } from './light-layers'
import { makeLayout } from './layout'
import { editableHandle } from './light-path'
import { lightMoveCenter, lightMoveHandles } from './move-handles'
import { lightMoveHelp } from './move-help'
import { lightObstacle, lightLayoutIssue } from './placement-check'
import { lightPlanDependencies, planLightContext } from './plan-light'
import { lightQuickActions } from './quick-actions'
import { resolveLightNode } from './resolved-light'
import { isStringLight, LIGHT_KIND, LightSettings, StringLightNode } from './schema'
import { allowDraftExit } from './store'
import { useSupportSelection } from './support-selection'
import { reconcileLightTransform } from './transform-attachment'

export const stringLightDefinition: NodeDefinition<typeof StringLightNode> = {
  kind: LIGHT_KIND,
  schemaVersion: 5,
  schema: StringLightNode,
  category: 'furnish',
  surfaceRole: 'furnishing',
  rendersChildren: false,
  defaults: () => ({
    object: 'node',
    parentId: null,
    visible: true,
    metadata: {},
    ...LightSettings.parse({}),
  }),
  capabilities: {
    selectable: { hitVolume: 'bbox' },
    selectionHighlight: 'hover',
    alignmentFootprint: lightAlignmentFootprint,
    duplicable: true,
    deletable: true,
    groupable: true,
    movable: {
      axes: ['x', 'y', 'z'],
      gridSnap: true,
      override: ({ node: input }) => {
        const node: unknown = input
        return isStringLight(node) && node.foliage ? { axes: [] } : null
      },
      isValidPosition: ({ node: input, position, rotation, levelId }) => {
        const node: unknown = input
        if (!isStringLight(node)) return false
        return !lightLayoutIssue({
          ...node,
          parentId: levelId ?? node.parentId,
          position: [...position],
          rotation: [node.rotation[0], rotation, node.rotation[2]],
        })
      },
    },
    rotatable: { axes: ['y'], snapAngles: [0, Math.PI / 4, Math.PI / 2, Math.PI] },
  },
  snapProfile: 'item',
  quickActions: lightQuickActions,
  handles: lightMoveHandles,
  extensions: {
    'editor:select-member-on-click': true,
    'editor:selection-grouping': groupSelection,
    'editor:selection-locked': locked,
    [CONTEXTUAL_HELP_NODE_EXTENSION_KEY]: lightMoveHelp,
    [PLACEMENT_OBSTACLE_EXTENSION]: lightObstacle,
    [ATTACHMENT_LIFECYCLE_EXTENSION]: lightAttachments,
    [NODE_UPDATE_EXTENSION]: reconcileLightTransform,
    [NODE_COPY_EXTENSION]: lightCopy,
    [NODE_REFERENCE_PATHS_EXTENSION]: [
      ['anchors', '*', 'nodeId'],
      ['anchors', '*', 'attachment', 'nodeId'],
      ['blend', 'fromId'],
      ['blend', 'toId'],
      ['surfaceTargets', '*'],
      ['boundary', 'detached', '*', 'nodeId'],
      ['boundary', 'sections', '*'],
      ['scatterAttachment', 'nodeId'],
      ['scatterAttachment', 'points', '*', 'attachment', 'nodeId'],
    ] satisfies NodeReferencePaths,
  },
  drafting: {
    surfaceQuery: true,
    exclusive: true,
    actions: () => import('./draft-actions'),
    beforeLeave: allowDraftExit,
  },
  parametrics: {
    groups: [],
    customPanel: () => import('./panel'),
    multiSection: () => import('./multi-light-panel'),
    onDelete: detachDeletedBlendSources,
  },
  renderer: { kind: 'parametric', module: () => import('./renderer') },
  tool: () => import('./tool'),
  affordanceTools: { selection: () => import('./handles') },
  floorplanAffordances: { 'move-control-point': pointAffordance },
  floorplan: (node, ctx) => {
    const children: FloorplanGeometry[] = []
    const addRow = (row: StringLightNode) => {
      row = resolveLightNode(
        row,
        planLightContext(row, (id) => ctx.resolve(id as never), ctx.sceneNodes),
      ).node
      const layout = makeLayout(row, ctx.sceneNodes)
      if (row.cableVisible)
        for (const run of layout.runs)
          children.push({
            kind: 'polyline',
            points: run.map((p) => [p[0], p[2]]),
            stroke: row.cableColor,
            strokeWidth: 0.02,
          })
      for (const bulb of layout.bulbs)
        children.push({
          kind: 'circle',
          cx: bulb.position[0],
          cy: bulb.position[2],
          r: Math.max(row.bulbSize / 2, 0.025),
          fill: bulb.color,
          stroke: '#6b7280',
          strokeWidth: 0.008,
        })
      if (row.metadata?.lightDraft === true && !row.foliage)
        row.points.forEach((p) => {
          children.push({
            kind: 'circle',
            cx: p[0],
            cy: p[2],
            r: 0.09,
            fill: '#6d5dd3',
            stroke: '#ffffff',
            strokeWidth: 0.025,
          })
        })
      return row
    }
    node = addRow(node)
    // The registry previews one node. Its transient companion in contextNodes
    // uses the same local frame and layout, without creating a scene object.
    if (node.metadata?.lightDraft === true && node.boundary?.side === 'both')
      ctx.siblings?.forEach((sibling: unknown) => {
        if (isStringLight(sibling) && sibling.metadata?.lightDraft === true) addRow(sibling)
      })
    if (ctx.viewState?.selected && node.mode === 'path' && !node.foliage) {
      const selection = useSupportSelection.getState()
      const selected = selection.nodeId === node.id ? selection.index : 0
      node.points.forEach((p, i) => {
        const dense = node.points.length > 10
        if (
          dense &&
          !node.missingSupports?.includes(i) &&
          i !== 0 &&
          i !== node.points.length - 1 &&
          i !== selected
        )
          return
        if (!dense || i === selected)
          for (const side of ['incoming', 'outgoing'] as const) {
            const offset = editableHandle(node, i, side)
            if (!offset || Math.hypot(offset[0], offset[2]) < 0.04) continue
            const point: [number, number] = [p[0] + offset[0], p[2] + offset[2]]
            children.push(
              {
                kind: 'polyline',
                points: [[p[0], p[2]], point],
                stroke: '#f59e0b',
                strokeWidth: 0.01,
              },
              {
                kind: 'endpoint-handle',
                point,
                state: 'idle',
                affordance: 'move-control-point',
                payload: { index: i, side },
              },
            )
          }
        children.push({
          kind: 'endpoint-handle',
          point: [p[0], p[2]],
          state: 'idle',
          affordance: 'move-control-point',
          payload: { index: i },
        })
      })
    }
    if (ctx.viewState?.selected && !node.foliage) {
      const center = lightMoveCenter(node)
      children.push({ kind: 'move-handle', point: [center[0], center[2]] })
    }
    return {
      kind: 'group',
      children,
      transform: { translate: [node.position[0], node.position[2]], rotate: -node.rotation[1] },
    }
  },
  floorplanDependencies: lightPlanDependencies,
  presentation: {
    label: '灯串',
    description: '路径悬挂、缠绕与灌木随机灯光',
    paletteSection: 'furnish',
    icon: { kind: 'url', src: STRING_LIGHT_ICON },
    hidden: true,
  },
  mcp: {
    description:
      'Editable string lights: interchangeable heads and cables, path, curtain, wrap, scatter, clips and stakes, deterministic placement, palettes and animation.',
  },
}

import type { AnyNodeId, NodeQuickAction } from '@pascal-app/core'
import { updateLight } from './commands'
import { locked } from './light-layers'
import { beginLightDrawing } from './drawing-session'
import { currentSupportPath } from './support-edit'
import {
  defaultSurfaceLayout,
  prepareSurfaceLayout,
  surfaceOptionsFromSupports,
} from './surface-layout'
import { useLightDraft } from './store'
import { STRING_LIGHT_ICON } from './icon'
import type { LightSettings, StringLightNode } from './schema'
import { useSurfaceMove } from './surface-move-store'
import { useEditor } from '@pascal-app/editor'

export function endpointStyle(
  node: StringLightNode,
  curve: 'straight' | 'sag',
): Partial<LightSettings> {
  if (node.foliage) throw new Error('请通过「调整枝叶范围」重新布灯。')
  const current = currentSupportPath(node)
  const spanKinds = current.spanKinds?.map((kind) =>
    kind === 'sag' || kind === 'straight' ? curve : kind,
  )
  return {
    mode: 'path',
    points: current.points,
    anchors: current.anchors,
    closed: current.closed,
    blend: null,
    ...(node.lineForm && {
      lineForm: {
        ...node.lineForm,
        kind: curve === 'straight' ? 'straight' : 'drape',
        knots: undefined,
      },
    }),
    curve,
    spanKinds,
    spanSag: [],
  }
}

export function lightQuickActions({ node }: { node: StringLightNode }): NodeQuickAction[] {
  if (node.mode !== 'path' || locked(node)) return []
  if (node.foliage) {
    if (!node.surfaceTargets[0]) return []
    return [
      {
        id: 'string-light:edit-foliage',
        label: '调整枝叶范围',
        title: '在原植物上调整范围、灯光密度或重新分布',
        icon: { kind: 'url', src: STRING_LIGHT_ICON },
        disabled: useEditor.getState().viewMode === '2d',
        run: () => {
          try {
            beginLightDrawing(undefined, 'auto', node)
          } catch (error) {
            useLightDraft.setState({
              error: error instanceof Error ? error.message : String(error),
            })
          }
          return undefined
        },
      },
    ]
  }
  const surfaceTargets = node.surfaceTargets.length
    ? node.surfaceTargets
    : [...new Set(node.anchors.map((anchor) => anchor.nodeId))]
  const surfaceNode = { ...node, surfaceTargets }
  const styles = (['straight', 'sag', 'follow', 'wrap'] as const).map((style) => ({
    id: `string-light:${style}`,
    label:
      style === 'straight'
        ? '拉直'
        : style === 'sag'
          ? '自然下垂'
          : style === 'follow'
            ? '贴合表面'
            : '缠绕',
    title:
      style === 'straight'
        ? '拉直各跨，保留挂点'
        : style === 'sag'
          ? '所有悬挂段一起下垂'
          : style === 'follow'
            ? '沿挂点路径贴合模型表面'
            : '沿两端范围缠绕模型',
    icon: { kind: 'url' as const, src: STRING_LIGHT_ICON },
    disabled:
      (style === 'wrap' && (surfaceTargets.length !== 1 || !node.parentId)) ||
      (style === 'follow' &&
        (!surfaceTargets.length || surfaceTargets.length > 100 || !node.parentId)),
    history: 'single' as const,
    run: () => {
      try {
        let patch: Partial<LightSettings>
        if (style === 'wrap' || style === 'follow') {
          const result = prepareSurfaceLayout(surfaceNode, node.parentId!, {
            ...defaultSurfaceLayout,
            ...(style === 'wrap' ? surfaceOptionsFromSupports(surfaceNode, node.parentId!) : {}),
            kind: style,
          })
          patch = { ...result.patch, surfaceTargets }
        } else patch = endpointStyle(node, style)
        updateLight(node.id, patch)
        useLightDraft.setState({ error: '' })
      } catch (error) {
        useLightDraft.setState({ error: error instanceof Error ? error.message : String(error) })
      }
      return { selectedIds: [node.id as AnyNodeId] }
    },
  }))
  return [
    {
      id: 'string-light:move-to-surface',
      label: '移到表面',
      title: '整串移动到点击的模型表面',
      icon: { kind: 'url', src: STRING_LIGHT_ICON },
      disabled: useEditor.getState().viewMode === '2d',
      run: () => {
        useSurfaceMove.setState({ nodeId: node.id })
        return { selectedIds: [node.id as AnyNodeId] }
      },
    },
    ...styles,
  ]
}

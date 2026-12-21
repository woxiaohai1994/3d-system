import {
  type AnyNodeId,
  canHostOnTop,
  type FloorplanAffordance,
  getStoredLevelHeight,
  type GridEvent,
  isLowProfileItemSurface,
  nodeRegistry,
  sceneRegistry,
  spatialGridManager,
  useLiveNodeOverrides,
  useScene,
} from '@pascal-app/core'
import { nodeSceneFrame } from '@pascal-app/core/procedural-items'
import {
  projectSceneSurfacePoint,
  querySceneSurface,
  type SceneSurfaceQueryOptions,
  sceneSurfaceTargets,
} from '@pascal-app/editor/surfaces'
import { Matrix4, type Mesh, Ray, Vector3 } from 'three'
import { updateLight } from './commands'
import { editableHandle, reshapeKnot } from './light-path'
import { isGlassHit, stakeGroundPoint } from './placement'
import { lightLayoutIssue } from './placement-check'
import { bindPlanLightSupports } from './plan-light'
import type { LightSettings, StringLightNode, Vec3 } from './schema'
import { clearLightSnapFeedback, snapLightWorldPoint } from './snapping'
import { useLightDraft } from './store'
import { currentSupportPath } from './support-edit'
import { useSupportSelection } from './support-selection'
import { moveLightSupport, resolveLightPoints } from './surface-anchors'

// The plan emits a grid event over paving, even when the walk covers a lawn.
// Resolve the top rendered slab in level coordinates. The mount picker needs
// the original world hit so it can use the same edge query as the 3D view.
export function floorplanStakeHits(
  levelId: string,
  event: Pick<GridEvent, 'position' | 'localPosition'>,
) {
  const [x, , z] = event.localPosition
  const top = spatialGridManager.getSlabElevationAt(levelId, x, z)
  const { slabId } = spatialGridManager.getPointedSupportSurface(
    levelId,
    [x, top + 1, z],
    [0, -1, 0],
  )
  return slabId ? [{ targetId: slabId, point: event.position }] : []
}

// In plan view the last support's Y is a useful hint on a wall, but the
// pointer only specifies XZ. A tabletop can be metres below the previous knot.
export function floorplanLightSurface(
  point: Vec3,
  radius: number,
  scope: SceneSurfaceQueryOptions,
) {
  const near = projectSceneSurfacePoint(point, radius, scope)
  const nodes = useScene.getState().nodes
  const previous = near && nodes[near.targetId as AnyNodeId]
  if (near && previous?.type !== 'ceiling' && (!previous || canHostOnTop(previous))) return near

  const level = nodes[scope.levelId as AnyNodeId]
  if (level?.type !== 'level') return null
  // Only registered top supports in the current scope can supply a new Y.
  // Looking through the entire level would pick roofs, ceilings or the floor.
  const targets = sceneSurfaceTargets(scope).filter(({ id }) => {
    const host = nodes[id as AnyNodeId]
    if (!host || !canHostOnTop(host)) return false
    const def = nodeRegistry.get(host.type)
    if (host.type === 'item') return !isLowProfileItemSurface(host)
    return (
      def?.surfaceRole === 'furnishing' ||
      def?.snapProfile === 'item' ||
      (def?.surfaceRole === 'joinery' && !!def.capabilities.surfaces?.top)
    )
  })
  if (!targets.length) return null
  const origin = new Vector3(0, getStoredLevelHeight(level), 0)
  sceneRegistry.nodes.get(level.id)?.localToWorld(origin)
  origin.x = point[0]
  origin.z = point[2]
  const top = querySceneSurface(new Ray(origin, new Vector3(0, -1, 0)), {
    ...scope,
    targetIds: targets.map((t) => t.id),
    accept: (object) => {
      if (object.userData.slotId === 'glass') return false
      const material = (object as Mesh).material
      return !(Array.isArray(material) ? material : [material]).some(
        (m) => m?.transparent && m.opacity < 1,
      )
    },
  })
  return top && top.normal[1] >= 0.75 ? top : null
}

export const pointAffordance: FloorplanAffordance<StringLightNode> = {
  start({ node, payload, initialPlanPoint }) {
    node = currentSupportPath(node)
    const index = Number((payload as { index: number }).index),
      object = sceneRegistry.nodes.get(node.id)
    const lookup = (id: string) => sceneRegistry.nodes.get(id)
    const dataFrame = !object
      ? nodeSceneFrame(node.id, { ...useScene.getState().nodes, [node.id]: node as never })
      : null
    const dataMatrix = dataFrame
      ? new Matrix4()
          .makeBasis(
            ...(dataFrame.axes.map((axis) => new Vector3(...axis)) as [Vector3, Vector3, Vector3]),
          )
          .setPosition(...dataFrame.position)
      : null
    const original = (object ? resolveLightPoints(node, object, lookup) : node.points)[index]
    if (original) useSupportSelection.getState().select(node.id, index)
    const side = (payload as { side?: 'incoming' | 'outgoing' }).side
    const tangent = side && original ? editableHandle(node, index, side) : undefined
    let patch: Partial<LightSettings> = {}
    let issue = ''
    const preview = () => {
      issue = lightLayoutIssue({ ...node, ...patch })
      useLightDraft.setState({ error: issue })
      useLiveNodeOverrides.getState().set(node.id, patch)
    }
    return {
      affectedIds: [node.id as AnyNodeId],
      apply({ planPoint, modifiers }) {
        if (!original) return
        const dx = planPoint[0] - initialPlanPoint[0],
          dz = planPoint[1] - initialPlanPoint[1],
          a = node.rotation[1]
        const x = original[0] + dx * Math.cos(a) - dz * Math.sin(a),
          z = original[2] + dx * Math.sin(a) + dz * Math.cos(a)
        const next: Vec3 = [x, original[1], z]
        if (tangent && side) {
          patch = reshapeKnot(node, index, {
            side,
            offset: [tangent[0] + x - original[0], tangent[1], tangent[2] + z - original[2]],
            independent: modifiers.altKey,
          })
          preview()
          return
        }
        const repairing = node.missingSupports?.includes(index)
        if (node.fixture === 'stake') {
          if (object) object.updateWorldMatrix(true, false)
          const frame = object?.matrixWorld ?? dataMatrix!
          const ground = stakeGroundPoint(
            node.parentId,
            null,
            new Vector3(...next).applyMatrix4(frame).toArray(),
          )
          if (!ground) {
            issue = '请在场地边界内选择地面。'
            useLightDraft.setState({ error: issue })
            return
          }
          const local = ground.applyMatrix4(frame.clone().invert()).toArray()
          patch = {
            points: node.points.map((p, i) => (i === index ? local : p)),
            missingSupports: node.missingSupports?.filter((k) => k !== index),
            anchors: node.anchors.filter((a) => a.index !== index),
          }
          preview()
          return
        }
        if (object) {
          object.updateWorldMatrix(true, false)
          const world = object.localToWorld(new Vector3(...next))
          const existing = node.anchors.find((a) => a.index === index)
          const hit =
            repairing || (existing && node.surfaceSnap !== false && !modifiers.altKey)
              ? floorplanLightSurface(world.toArray(), 0.15, {
                  targetIds: existing ? [existing.nodeId] : undefined,
                  excludeIds: [node.id],
                  levelId: node.parentId,
                })
              : null
          if (isGlassHit(hit)) {
            issue = '这里是玻璃，请点门窗边框或选择自动沿边。'
            useLightDraft.setState({ error: issue })
            return
          }
          if (repairing && !hit) {
            issue = '请将断开的挂点拖到可安装的表面。'
            useLightDraft.setState({ error: issue })
            return
          }
          if (existing && node.surfaceSnap !== false && !modifiers.altKey && !hit) {
            issue = '移回绑定表面，或按 Alt 解除吸附。'
            useLightDraft.setState({ error: issue })
            return
          }
          const snapped = snapLightWorldPoint(hit ? new Vector3(...hit.point) : world, {
            view: '2d',
            levelId: node.parentId,
            excludeId: node.id,
            surface: hit,
            bypass: modifiers.altKey,
            referencePoints: node.points
              .filter((_, i) => i !== index)
              .map((p) => object.localToWorld(new Vector3(...p)).toArray() as Vec3),
          })
          patch = moveLightSupport(
            node,
            object,
            index,
            snapped.point,
            lookup,
            snapped.surface?.targetId,
            snapped.surface?.normal as Vec3 | undefined,
          )
        } else {
          if (repairing) {
            issue = '请切换到三维视图重挂，或在属性面板跨接。'
            useLightDraft.setState({ error: issue })
            return
          }
          const world = new Vector3(...next).applyMatrix4(dataMatrix!)
          const snapped = snapLightWorldPoint(world, {
            view: '2d',
            levelId: node.parentId,
            excludeId: node.id,
            bypass: modifiers.altKey,
            referencePoints: node.points
              .filter((_, i) => i !== index)
              .map((p) => new Vector3(...p).applyMatrix4(dataMatrix!).toArray() as Vec3),
          }).point
          snapped.applyMatrix4(dataMatrix!.clone().invert())
          patch = {
            points: node.points.map((p, i) => (i === index ? (snapped.toArray() as Vec3) : p)),
            anchors: modifiers.altKey
              ? node.anchors.filter((a) => a.index !== index)
              : node.anchors,
          }
          const nodes = useScene.getState().nodes
          patch.anchors = bindPlanLightSupports(
            { ...node, ...patch },
            (id) => nodes[id as AnyNodeId],
            nodes,
          ).anchors
        }
        preview()
      },
      canCommit: () => {
        clearLightSnapFeedback()
        if (issue || !original) useLiveNodeOverrides.getState().clear(node.id)
        return !!original && !issue
      },
      commit() {
        clearLightSnapFeedback()
        try {
          if (Object.keys(patch).length) updateLight(node.id, patch)
        } catch (error) {
          useLightDraft.setState({ error: String(error) })
        } finally {
          useLiveNodeOverrides.getState().clear(node.id)
        }
      },
    }
  },
}

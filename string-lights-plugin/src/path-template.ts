import { type AnyNodeId, findLevelAncestorId, sceneRegistry, useScene } from '@pascal-app/core'
import { projectSceneSurfacePoint } from '@pascal-app/editor/surfaces'
import { Euler, Matrix4, Vector3 } from 'three'
import type { LightAnchor } from './attachment'
import { isGlassHit } from './placement'
import type { Vec3 } from './schema'
import { useLightDraft } from './store'

type Point = [number, number]
type Knot = [Point, Point, Point]
// Normalized positions and relative handles. These are editable path data.
const heart: Knot[] = [
  [
    [0, 0.24],
    [0.14, 0.28],
    [-0.14, 0.28],
  ],
  [
    [-0.5, 0.18],
    [0, 0.29],
    [0, -0.25],
  ],
  [
    [0, -0.46],
    [-0.14, 0.16],
    [0.14, 0.16],
  ],
  [
    [0.5, 0.18],
    [0, -0.25],
    [0, 0.29],
  ],
]
export type ShapeDraft = { center: Vec3; anchor: LightAnchor; width: number; angle: number }

export function heartKnots(center: Vec3, normal: Vec3, width: number, angle: number) {
  const face = new Vector3(...normal).normalize()
  const up = Math.abs(face.y) > 0.97 ? new Vector3(0, 0, -1) : new Vector3(0, 1, 0)
  const right = up
    .clone()
    .cross(face)
    .normalize()
    .applyAxisAngle(face, (angle * Math.PI) / 180)
  up.crossVectors(face, right)
  const vector = ([x, y]: Point) =>
    right
      .clone()
      .multiplyScalar(x * width)
      .addScaledVector(up, y * width)
  return {
    points: heart.map(([p]) =>
      vector(p)
        .add(new Vector3(...center))
        .toArray(),
    ),
    tangents: heart.map(([, a, b]) => ({
      incoming: vector(a).toArray(),
      outgoing: vector(b).toArray(),
    })),
  }
}

export function previewHeart(width = 1.6, angle = 0) {
  const { settings, shape, points, anchors } = useLightDraft.getState()
  const center = shape?.center ?? points[0],
    anchor = shape?.anchor ?? anchors[0]
  if (!center || !anchor?.normal) throw new Error('请先在平面上选一个中心点。')
  const host = sceneRegistry.nodes.get(anchor.nodeId)
  const levelId = findLevelAncestorId(anchor.nodeId as AnyNodeId, useScene.getState().nodes)
  const parent = levelId && sceneRegistry.nodes.get(levelId)
  if (!host || !parent) throw new Error('请先选择墙面或桌面。')
  host.updateWorldMatrix(true, false)
  const frame = parent.matrixWorld
    .clone()
    .multiply(new Matrix4().makeTranslation(...settings.position))
    .multiply(new Matrix4().makeRotationFromEuler(new Euler(...settings.rotation)))
  const guide = heartKnots(center, anchor.normal, width, angle)
  const next = guide.points.map((p, index) => {
    const world = new Vector3(...p).applyMatrix4(frame)
    const hit = projectSceneSurfacePoint(world.toArray(), Math.max(0.08, settings.bulbSize * 2), {
      targetIds: [anchor.nodeId],
    })
    if (!hit || hit.targetId !== anchor.nodeId || isGlassHit(hit))
      throw new Error('爱心超出表面，请缩小尺寸或移动中心点。')
    return {
      ...anchor,
      index,
      localPosition: host.worldToLocal(world.clone()).toArray(),
      referencePosition: parent.worldToLocal(world).toArray(),
      attachment: undefined,
    }
  })
  useLightDraft.setState({
    shape: { center, anchor, width, angle },
    points: guide.points,
    anchors: next,
    feedback: null,
    issue: '',
    error: '',
    settings: {
      ...settings,
      curve: 'bezier',
      closed: true,
      spanKinds: [],
      spanSag: [],
      tangents: guide.tangents,
    },
  })
}

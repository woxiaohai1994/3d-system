import { type AnyNodeId, sceneRegistry } from '@pascal-app/core'
import { createSceneSurfaceQuery, sceneSurfaceBounds } from '@pascal-app/editor/surfaces'
import { Matrix3, Matrix4, Object3D, Quaternion, Vector3 } from 'three'
import { buildCable } from './layout'
import { isStringLight, type LightSettings, type Vec3 } from './schema'
import { currentSupportPath } from './support-edit'
import { followSurface, type SurfaceDirection, wrapSurface } from './surface-path'
import { lightSurfaceScope } from './surface-scope'

export type SurfaceLayoutOptions = {
  kind: 'follow' | 'wrap'
  clearance: number
  step: number
  range: number
  direction: SurfaceDirection
  start: number
  end: number
  turns: number
  phase: number
  endPhase?: number
  startPoint?: Vec3
  endPoint?: Vec3
  samplesPerTurn: number
  radius?: number
  centerX: number
  centerZ: number
  clockwise: boolean
}

export function surfaceOptionsFromSupports(value: LightSettings, parentId: string) {
  if (value.surfaceTargets.length !== 1 || value.points.length < 2) return {}
  const host = sceneRegistry.nodes.get(value.surfaceTargets[0]!)
  const parent = sceneRegistry.nodes.get(parentId)
  if (!host || !parent) return {}
  host.updateWorldMatrix(true, false)
  parent.updateWorldMatrix(true, false)
  const frame = new Matrix4().compose(
    host.getWorldPosition(new Vector3()),
    host.getWorldQuaternion(new Quaternion()),
    new Vector3(1, 1, 1),
  )
  const inverse = frame.clone().invert()
  const bounds = sceneSurfaceBounds(lightSurfaceScope(value, parentId), inverse)
  if (!bounds) return {}
  const current = isStringLight(value) ? currentSupportPath(value) : value
  const light = new Object3D()
  light.position.fromArray(current.position)
  light.rotation.set(...current.rotation)
  light.updateMatrix()
  const world = new Matrix4().multiplyMatrices(parent.matrixWorld, light.matrix)
  const a = new Vector3(...current.points[0]!).applyMatrix4(world).applyMatrix4(inverse)
  const b = new Vector3(...current.points.at(-1)!).applyMatrix4(world).applyMatrix4(inverse)
  const height = bounds.max.y - bounds.min.y
  if (height < 1e-6) return {}
  const center = bounds.getCenter(new Vector3())
  return {
    start: Math.max(0, Math.min(1, (a.y - bounds.min.y) / height)),
    end: Math.max(0, Math.min(1, (b.y - bounds.min.y) / height)),
    phase: Math.atan2(a.z, a.x),
    endPhase: Math.atan2(b.z, b.x),
    startPoint: a.toArray() as Vec3,
    endPoint: b.toArray() as Vec3,
    centerX: -center.x,
    centerZ: -center.z,
    radius: Math.max(Math.hypot(a.x, a.z), Math.hypot(b.x, b.z)) * 2 + 0.1,
  }
}
export const defaultSurfaceLayout: SurfaceLayoutOptions = {
  kind: 'follow',
  clearance: 0,
  step: 0.15,
  range: 0.3,
  direction: 'nearest',
  start: 0.05,
  end: 0.9,
  turns: 5,
  phase: 0,
  samplesPerTurn: 32,
  centerX: 0,
  centerZ: 0,
  clockwise: false,
}

export function prepareSurfaceLayout(
  value: LightSettings,
  parentId: string,
  options: SurfaceLayoutOptions,
  resolved = false,
) {
  if (value.foliage) throw new Error('请通过「调整枝叶范围」重新布灯。')
  if (!value.surfaceTargets.length) throw new Error('请先选择交互模型。')
  const scope = lightSurfaceScope(value, parentId)
  const parent = sceneRegistry.nodes.get(parentId as AnyNodeId)
  if (!parent) throw new Error('请等待楼层加载。')
  parent.updateWorldMatrix(true, false)
  const current = !resolved && isStringLight(value) ? currentSupportPath(value) : value
  const light = new Object3D()
  light.position.fromArray(current.position)
  light.rotation.set(...current.rotation)
  light.updateMatrix()
  light.matrixWorld.multiplyMatrices(parent.matrixWorld, light.matrix)
  const inverse = light.matrixWorld.clone().invert()
  const cast = createSceneSurfaceQuery({ ...scope, batch: true })
  // Seat the conductor like a wrapped column. A larger bulb must never lift the whole wire.
  const clearance =
    options.clearance === 0 ? Math.max(0.001, value.cableRadius * 0.65) : options.clearance
  const closed = options.kind === 'follow' && current.closed
  let result: ReturnType<typeof followSurface>
  if (options.kind === 'wrap') {
    if (value.surfaceTargets.length !== 1) throw new Error('缠绕时请选择一个树干、柱子或模型分组。')
    const host = sceneRegistry.nodes.get(value.surfaceTargets[0]!)
    if (!host) throw new Error('请等待交互模型加载。')
    host.updateWorldMatrix(true, false)
    const frame = new Matrix4().compose(
      host.getWorldPosition(new Vector3()),
      host.getWorldQuaternion(new Quaternion()),
      new Vector3(1, 1, 1),
    )
    const localBounds = sceneSurfaceBounds(scope, frame.clone().invert())
    if (!localBounds) throw new Error('模型没有可用的表面范围。')
    result = wrapSurface(localBounds, frame, cast, { ...options, clearance })
  } else {
    const curved =
      !!current.lineForm ||
      current.spanKinds?.some((k) => k === 'bezier' || k === 'smooth') ||
      current.curve === 'bezier' ||
      current.curve === 'smooth'
    const guide = curved
      ? buildCable({ ...current, sag: 0, spanSag: [], cableJitter: 0 })
      : current.points
    const guides = (curved && current.closed ? guide.slice(0, -1) : guide).map(
      (p) => new Vector3(...p).applyMatrix4(light.matrixWorld).toArray() as Vec3,
    )
    result = followSurface(guides, cast, { ...options, clearance, closed })
    if (closed) result.samples.pop()
  }

  // Connect supported samples directly. Never save an unprojected guide point
  // or wrap search radius as a floating anchor, including across the closing seam.
  const samples = result.samples.filter(
    (sample) => sample.targetId && sceneRegistry.nodes.has(sample.targetId),
  )
  const missed = result.samples.length - samples.length
  if (!samples.length) throw new Error('未命中可查询的表面，请检查模型、路径或搜索范围。')
  const points = samples.map((s) => new Vector3(...s.point).applyMatrix4(inverse).toArray() as Vec3)
  if (!points.some((point) => point.some((v, i) => Math.abs(v - points[0]![i]!) > 1e-6)))
    throw new Error('贴合路径需要两个不同的落点，请调整路径或搜索范围。')

  const normalMatrix = new Matrix3().getNormalMatrix(inverse)
  const anchors = samples.map((sample, index) => {
    const host = sceneRegistry.nodes.get(sample.targetId!)!
    const world = new Vector3(...sample.point)
    return {
      index,
      nodeId: sample.targetId!,
      localPosition: host.worldToLocal(world.clone()).toArray(),
      referencePosition: parent.worldToLocal(world).toArray(),
      normal:
        sample.normal && new Vector3(...sample.normal).applyNormalMatrix(normalMatrix).toArray(),
    }
  })
  const patch: Partial<LightSettings> = {
    mode: 'path',
    points,
    anchors,
    curve: 'straight',
    lineForm: undefined,
    lineStations: undefined,
    spanSag: [],
    tangents: [],
    spanKinds: [],
    closed: closed && points.length >= 3,
    blend: null,
    cableVisible: true,
  }
  return { samples, missed, patch, effectiveClearance: clearance }
}

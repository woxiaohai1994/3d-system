import { type MotionBlockage, OVERLAY_LAYER } from '@pascal-app/viewer'
import { useEffect, useMemo } from 'react'
import { BufferGeometry, type Vector3 } from 'three'
import { LineBasicNodeMaterial } from 'three/webgpu'
import { useI18n } from '../../i18n'
import { worldToFloorplanLocalPoint } from '../../lib/floorplan/geometry'
import { useSceneAnimation } from '../scene-animation/store'
import { useFloorplanMoveRecordingPreview } from './motion-move-recording'
import { useObjectMotion } from './motion-object-store'
import { usePathDrawing } from './motion-path-drawing'
import {
  motionReferenceColors,
  useMotionReferenceCameraGuide,
  useMotionReferencePaths,
} from './motion-reference-data'

function ReferenceLine({ points, color }: { points: Vector3[]; color: string }) {
  const geometry = useMemo(
    () =>
      new BufferGeometry().setFromPoints(
        points.flatMap((point, i) => (i ? [points[i - 1]!, point] : [])),
      ),
    [points],
  )
  const material = useMemo(() => new LineBasicNodeMaterial({ color, depthTest: false }), [color])
  useEffect(() => () => geometry.dispose(), [geometry])
  useEffect(() => () => material.dispose(), [material])
  return (
    <lineSegments
      dispose={null}
      geometry={geometry}
      layers={OVERLAY_LAYER}
      material={material}
      raycast={() => {}}
    />
  )
}

function ReferencePoint({ position, color }: { position: Vector3; color: string }) {
  return (
    <mesh layers={OVERLAY_LAYER} position={position} raycast={() => {}}>
      <sphereGeometry args={[0.08, 10, 8]} />
      <meshBasicMaterial color={color} depthTest={false} />
    </mesh>
  )
}

function ReferenceCameraGuide() {
  const guide = useMotionReferenceCameraGuide()
  if (!guide) return null
  const color = motionReferenceColors.camera
  return (
    <>
      <ReferencePoint position={guide.position} color={color} />
      <ReferenceLine points={[guide.position, guide.forward]} color={color} />
      {guide.target && (
        <>
          <ReferencePoint position={guide.target} color={color} />
          <ReferenceLine points={[guide.position, guide.target]} color={color} />
        </>
      )}
    </>
  )
}

export function MotionReferenceLayer() {
  const paths = useMotionReferencePaths()
  const objectId = useObjectMotion((s) => s.nodeId)
  const cameraView = useSceneAnimation((s) => s.cameraView)
  const drawing = usePathDrawing((s) => s.nodeId)
  const editingId = useSceneAnimation((s) =>
    s.open && s.timelineVisible && s.segmentId && (!s.cameraView || objectId)
      ? (objectId ?? s.cameraId)
      : null,
  )
  if (!paths.length || drawing) return null
  return (
    <group userData={{ cameraHelper: true, motionReference: true }}>
      {paths
        .filter((path) => path.id !== editingId)
        .map(({ id, color, points }) => (
          <group key={id} name={`motion-reference:${id}`}>
            {points.length === 1 ? (
              <ReferencePoint position={points[0]!} color={color} />
            ) : (
              <ReferenceLine points={points} color={color} />
            )}
          </group>
        ))}
      {!cameraView && <ReferenceCameraGuide />}
    </group>
  )
}

type PlanProjection = (point: Vector3) => { x: number; y: number }

function FloorplanCameraGuide({
  project,
  unitsPerPixel,
}: {
  project: PlanProjection
  unitsPerPixel: number
}) {
  const guide = useMotionReferenceCameraGuide()
  if (!guide) return null
  const origin = project(guide.position)
  const forward = project(guide.forward)
  const target = guide.target ? project(guide.target) : null
  const color = motionReferenceColors.camera
  const targetRadius = Math.min(4 * unitsPerPixel, 0.2)
  return (
    <g data-motion-reference-camera={guide.id} fill="none" stroke={color}>
      {target && (
        <>
          <line
            x1={origin.x}
            y1={origin.y}
            x2={target.x}
            y2={target.y}
            strokeDasharray="4 4"
            vectorEffect="non-scaling-stroke"
          />
          <circle cx={target.x} cy={target.y} r={targetRadius} vectorEffect="non-scaling-stroke" />
        </>
      )}
      <line
        x1={origin.x}
        y1={origin.y}
        x2={forward.x}
        y2={forward.y}
        strokeWidth={2}
        vectorEffect="non-scaling-stroke"
      />
      <circle
        cx={origin.x}
        cy={origin.y}
        r={0.001}
        strokeWidth={7}
        vectorEffect="non-scaling-stroke"
      />
    </g>
  )
}

const blockageText: Record<MotionBlockage['reason'], [string, string]> = {
  'step-too-high': ['台阶过高', 'Step too high'],
  'stair-too-narrow': ['楼梯宽度不足', 'Stair too narrow'],
  'drop-too-high': ['落差过高', 'Drop too high'],
  clearance: ['通行净空不足', 'Insufficient clearance'],
}

export function FloorplanMoveRecordingPath({ levelId }: { levelId?: string | null }) {
  const preview = useFloorplanMoveRecordingPreview((state) => state.preview)
  if (!preview || preview.levelId !== levelId) return null
  return (
    <polyline
      data-motion-recording-path={preview.nodeId}
      fill="none"
      points={preview.points.map(([x, , z]) => `${x},${z}`).join(' ')}
      pointerEvents="none"
      stroke={motionReferenceColors.object}
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth={2}
      vectorEffect="non-scaling-stroke"
    />
  )
}

export function FloorplanMotionReferenceLayer({
  buildingPosition,
  buildingRotationY,
  unitsPerPixel,
}: {
  buildingPosition: readonly [number, number, number]
  buildingRotationY: number
  unitsPerPixel: number
}) {
  const objectId = useObjectMotion((s) => s.nodeId)
  const zh = useI18n().locale === 'zh-CN'
  const drawingId = usePathDrawing((s) => (s.view === '2d' ? s.nodeId : null))
  const activeId = useSceneAnimation((s) =>
    s.open &&
    (s.timelineVisible || s.playing) &&
    !s.exporting &&
    !s.previewing &&
    s.workspace === 'shot'
      ? (objectId ?? s.cameraId)
      : null,
  )
  const paths = useMotionReferencePaths(activeId).filter((path) => path.id !== drawingId)
  if (!paths.length) return null
  const project: PlanProjection = ({ x, z }) =>
    worldToFloorplanLocalPoint(x, z, buildingPosition, buildingRotationY)
  return (
    <g pointerEvents="none">
      {paths.map(({ id, color, points }) => {
        const projected = points.map(project)
        const first = projected[0]!
        const collapsed = projected.every(({ x, y }) => Math.hypot(x - first.x, y - first.y) < 1e-6)
        return collapsed ? (
          <circle
            key={id}
            data-motion-reference={id}
            cx={first.x}
            cy={first.y}
            r={0.001}
            stroke={color}
            strokeWidth={6}
            vectorEffect="non-scaling-stroke"
          />
        ) : (
          <polyline
            key={id}
            data-motion-reference={id}
            fill="none"
            stroke={color}
            strokeWidth={2}
            strokeLinecap="round"
            strokeDasharray="6 4"
            vectorEffect="non-scaling-stroke"
            points={projected.map(({ x, y }) => `${x},${y}`).join(' ')}
          />
        )
      })}
      {paths.map(({ id, blockage }) => {
        if (!blockage) return null
        const { x, y } = project(blockage.point)
        const reason = blockageText[blockage.reason][zh ? 0 : 1]
        const label = blockage.obstacleName ? `${reason} (${blockage.obstacleName})` : reason
        return (
          <g
            key={id}
            data-motion-blockage={blockage.reason}
            data-motion-obstacle={blockage.obstacleId}
            aria-label={label}
          >
            <title>{label}</title>
            <circle
              cx={x}
              cy={y}
              r={0.001}
              stroke="#ef4444"
              strokeWidth={10}
              vectorEffect="non-scaling-stroke"
            />
            <text
              x={x + 9 * unitsPerPixel}
              y={y - 9 * unitsPerPixel}
              fontSize={12 * unitsPerPixel}
              fontWeight={600}
              fill="#b91c1c"
              stroke="#fff"
              strokeWidth={3}
              strokeLinejoin="round"
              paintOrder="stroke"
              vectorEffect="non-scaling-stroke"
            >
              {label}
            </text>
          </g>
        )
      })}
      <FloorplanCameraGuide project={project} unitsPerPixel={unitsPerPixel} />
    </g>
  )
}

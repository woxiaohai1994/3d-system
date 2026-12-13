import {
  type AnyNode,
  type AnyNodeId,
  type MotionTrack,
  nodeRegistry,
  sceneRegistry,
  type TransformPose,
  useScene,
} from '@pascal-app/core'
import useViewer from '../store/use-viewer'
import { createGroundMotion } from './ground-motion'
import { createTransformMotionEvaluator, type TransformTrack } from './transform-motion'

export function groundMotionLevel(
  node: AnyNode | null | undefined,
  nodes: Record<string, AnyNode>,
) {
  if (!node?.parentId) return null
  const parent = nodes[node.parentId]
  const placement = nodeRegistry.get(node.type)?.capabilities?.floorPlaced
  return parent?.type === 'level' && placement && (!placement.applies || placement.applies(node))
    ? parent
    : null
}

type ObjectTrack = TransformTrack & Pick<MotionTrack, 'nodeId' | 'parentId'>

const cache = new WeakMap<
  TransformTrack['points'],
  {
    nodeId: string
    parentId: ObjectTrack['parentId']
    segments: TransformTrack['segments']
    nodes: Record<string, AnyNode>
    geometry: number
    registry: number
    evaluator: ReturnType<typeof buildEvaluator>
  }
>()

function buildEvaluator(track: ObjectTrack, nodes: Record<string, AnyNode>) {
  const evaluator = createTransformMotionEvaluator(track)
  const node = nodes[track.nodeId as AnyNodeId]
  const level = groundMotionLevel(node, nodes)
  const ground =
    node &&
    level &&
    track.parentId === level.id &&
    track.segments?.some((segment) => segment.followGround)
      ? createGroundMotion(track, evaluator, node, level.id, nodes)
      : null
  return {
    blockage: ground?.blockage ?? null,
    sample(time: number) {
      const state = evaluator.sampleState(time)
      if (!state) return null
      const { index, u, pose } = state
      return ground?.sample(index, u, pose, time) ?? pose
    },
    positionAt(index: number, at: number) {
      const position = evaluator.positionAt(index, at)
      const point = track.points[index]!
      if (ground)
        position.y = ground.authoredHeight(index, { ...point, position: position.toArray() })
      return position
    },
  }
}

export function createObjectMotionEvaluator(track: ObjectTrack) {
  const nodes = useScene.getState().nodes
  const geometry = useViewer.getState().geometryRevision
  const registry = sceneRegistry.revision
  const cached = cache.get(track.points)
  if (
    cached?.nodeId === track.nodeId &&
    cached.parentId === track.parentId &&
    cached.segments === track.segments &&
    cached.nodes === nodes &&
    cached.geometry === geometry &&
    cached.registry === registry
  )
    return cached.evaluator
  const evaluator = buildEvaluator(track, nodes)
  cache.set(track.points, {
    nodeId: track.nodeId,
    parentId: track.parentId,
    segments: track.segments,
    nodes,
    geometry,
    registry,
    evaluator,
  })
  return evaluator
}

export function sampleObjectMotion(track: MotionTrack, time: number): TransformPose {
  return createObjectMotionEvaluator(track).sample(time)!
}

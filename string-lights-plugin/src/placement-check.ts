import {
  type ObstacleSegment,
  type PlacementObstacle,
  sceneRegistry,
  useInteractive,
} from '@pascal-app/core'
import { nodeLevelFrame } from '@pascal-app/core/procedural-items'
import { Matrix4, Vector3 } from 'three'
import { useLightAssets } from './assets'
import { canopyRows, neededSupports } from './canopy'
import { hasDrops } from './drop-path'
import { calibratedLampBounds } from './geometry'
import { makeLayout } from './layout'
import { emptyLayoutHint } from './layout-hint'
import { planLightContext } from './plan-light'
import { liveLightContext, resolveLightNode } from './resolved-light'
import type { LightSettings, StringLightNode } from './schema'
import { visitLightEnvelope } from './surface-clearance'

export { surfaceOffset } from './bulb-shape'

function checkPath(current: StringLightNode) {
  if (current.mode !== 'path' || current.missingSupports?.length) return ''
  const [first] = current.points
  if (!first || current.points.every((p) => p.every((v, i) => v === first[i])))
    return '路径需要至少两个不同的位置。'
  if (current.canopy) {
    if (current.fixture !== 'strand') return '天幕请选择普通灯串。'
    if (current.points.length < neededSupports(current.canopy)) return '请先选好两条边或汇聚点。'
    if (canopyRows(current).some(([a, b]) => Math.hypot(a[0] - b[0], a[2] - b[2]) < 0.12))
      return '两条边过近，请重新选择对面。'
  }
  return ''
}

// A reference image needs a drawable layout. Only generators that can omit
// entire runs need a layout check. Free paths never probe scene obstacles.
export function lightLayoutIssue(node: StringLightNode) {
  const invalid = checkPath(node)
  if (invalid || node.mode !== 'path' || node.missingSupports?.length) return invalid
  if (
    !hasDrops(node) &&
    !node.boundary &&
    !node.frameSeat &&
    !node.railSeat &&
    node.fixture !== 'clip'
  )
    return ''
  const current = resolveLightNode(node, { ...liveLightContext(), override: undefined }).node
  const layout = makeLayout(current)
  if (layout.bulbs.length) return ''
  return emptyLayoutHint(current, layout)?.message ?? '当前路径没有可显示的灯，请调整范围。'
}

export function assertLightLayout(node: StringLightNode) {
  const issue = lightLayoutIssue(node)
  if (issue) throw new Error(issue)
}

// Native placement of other objects can still query the installed light's envelope.
function lampBounds(n: LightSettings, id: string) {
  return calibratedLampBounds(
    n,
    useLightAssets.getState().mounted[id],
    n.asset ? sceneRegistry.nodes.get(id) : undefined,
  )
}

type Runtime = ReturnType<typeof useInteractive.getState>
const obstacles = new WeakMap<
  object,
  Map<
    string,
    {
      doors: Runtime['doors']
      windows: Runtime['windows']
      segments: ObstacleSegment[]
    }
  >
>()
export const lightObstacle: PlacementObstacle<StringLightNode> = (node, nodes, ignored) => {
  if (node.anchors.length && node.anchors.every((a) => ignored.has(a.nodeId))) return []
  let byId = obstacles.get(nodes)
  if (!byId) {
    byId = new Map()
    obstacles.set(nodes, byId)
  }
  const stored = byId.get(node.id)
  const { doors, windows } = useInteractive.getState()
  if (stored && stored.doors === doors && stored.windows === windows) return stored.segments
  const effective = resolveLightNode(
    node,
    planLightContext(node, (id) => nodes[id], nodes),
  ).node
  const frame = nodeLevelFrame(node.id, nodes)
  const [x, y, z] = frame.axes
  const world = new Matrix4()
    .makeBasis(new Vector3(...x), new Vector3(...y), new Vector3(...z))
    .setPosition(...frame.position)
  const segments: ObstacleSegment[] = []
  visitLightEnvelope(
    effective,
    world,
    lampBounds(effective, node.id),
    (a, b, radius) => {
      segments.push({ from: a.toArray(), to: b.toArray(), radius })
    },
    nodes,
  )
  byId.set(node.id, { doors, windows, segments })
  return segments
}

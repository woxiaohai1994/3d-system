import {
  type BlockNode,
  type FloorplanGeometry,
  type FloorplanPoint,
  type GeometryContext,
  convexHull2D,
} from '@pascal-app/core'

export function buildBlockFloorplan(
  node: BlockNode,
  ctx?: GeometryContext,
): FloorplanGeometry | null {
  const points = convexHull2D<FloorplanPoint>(
    node.topology.vertices.map((vertex) => [vertex.position[0], vertex.position[2]]),
  )
  if (points.length < 3) return null
  const selected = ctx?.viewState?.selected ?? false
  return {
    kind: 'group',
    transform: { translate: [node.position[0], node.position[2]], rotate: -node.rotation },
    children: [
      {
        kind: 'polygon',
        points,
        fill: selected ? '#fed7aa' : '#cbd5e1',
        fillOpacity: selected ? 0.55 : 0.72,
        stroke: selected ? (ctx?.viewState?.palette?.selectedStroke ?? '#f97316') : '#475569',
        strokeWidth: selected ? 0.03 : 0.018,
        pointerEvents: 'all',
      },
    ],
  }
}

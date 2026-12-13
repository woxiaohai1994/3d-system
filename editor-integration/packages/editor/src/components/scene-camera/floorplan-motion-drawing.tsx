import { useScene } from '@pascal-app/core'
import { Vector3 } from 'three'
import { drawingCurves, pathDrawingParentToPlan, usePathDrawing } from './motion-path-drawing'

export function FloorplanMotionDrawing({
  levelId,
  unitsPerPixel,
}: {
  levelId: string | null | undefined
  unitsPerPixel: number
}) {
  const drawing = usePathDrawing()
  const node = useScene((s) =>
    drawing.nodeId ? s.nodes[drawing.nodeId as keyof typeof s.nodes] : null,
  )
  if (!node || !levelId || drawing.levelId !== levelId || drawing.view !== '2d') return null
  const parentToPlan = pathDrawingParentToPlan(levelId, node.parentId)
  if (!parentToPlan || !drawing.points.length) return null
  const project = (point: Vector3) => {
    const plan = point.applyMatrix4(parentToPlan)
    return [plan.x, plan.z]
  }
  const curves = drawingCurves(drawing.points, drawing.tangents)
  const radius = Math.min(4 * unitsPerPixel, 0.16)
  const points = drawing.points.map((point) => project(new Vector3(...point)))
  const commands = [`M ${points[0]!.join(' ')}`]
  curves.forEach(([outgoing, incoming], index) => {
    const a = new Vector3(...drawing.points[index]!).add(new Vector3(...outgoing))
    const b = new Vector3(...drawing.points[index + 1]!).add(new Vector3(...incoming))
    commands.push(
      `C ${project(a).join(' ')} ${project(b).join(' ')} ${points[index + 1]!.join(' ')}`,
    )
  })
  return (
    <g data-floorplan-motion-drawing stroke="#fbbf24" fill="none">
      <path
        d={commands.join(' ')}
        strokeWidth={2}
        vectorEffect="non-scaling-stroke"
        pointerEvents="none"
      />
      {drawing.points.map((point, index) => {
        const tangent = new Vector3(...(drawing.tangents[index] ?? [0, 0, 0]))
        const [x, y] = points[index]!
        const [leftX, leftY] = project(new Vector3(...point).sub(tangent))
        const [rightX, rightY] = project(new Vector3(...point).add(tangent))
        return (
          <g key={index}>
            {tangent.lengthSq() > 0.0001 && (
              <>
                <line
                  x1={leftX}
                  y1={leftY}
                  x2={rightX}
                  y2={rightY}
                  vectorEffect="non-scaling-stroke"
                  pointerEvents="none"
                />
                <circle
                  data-motion-path-point={index}
                  data-motion-path-sign={-1}
                  cx={leftX}
                  cy={leftY}
                  r={radius}
                  fill="#fbbf24"
                  stroke="white"
                  strokeWidth={1}
                  vectorEffect="non-scaling-stroke"
                />
                <circle
                  data-motion-path-point={index}
                  data-motion-path-sign={1}
                  cx={rightX}
                  cy={rightY}
                  r={radius}
                  fill="#fbbf24"
                  stroke="white"
                  strokeWidth={1}
                  vectorEffect="non-scaling-stroke"
                />
              </>
            )}
            <circle
              data-motion-path-point={index}
              cx={x}
              cy={y}
              r={radius}
              fill="#0284c7"
              stroke="white"
              strokeWidth={1.5}
              vectorEffect="non-scaling-stroke"
            />
          </g>
        )
      })}
    </g>
  )
}

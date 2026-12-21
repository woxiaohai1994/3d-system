'use client'
import { markToolCancelConsumed, swallowNextClick } from '@pascal-app/editor'
import { nearestSurfaceEdges } from '@pascal-app/editor/surfaces'
import { Html } from '@react-three/drei'
import { useFrame, useThree } from '@react-three/fiber'
import { MoveHorizontal, MoveVertical, Move } from 'lucide-react'
import { useEffect, useMemo, useRef } from 'react'
import { type Camera, type Group, type Matrix4, Vector3 } from 'three'
import { useText } from './controls'
import type { RailSeat } from './fence-guide'
import type { FrameSeat } from './frame-guide'
import { adjustFrameSeat, adjustRailSeat } from './quick-install'
import { singleRail } from './rail-run'
import type { Vec3 } from './schema'
import { useLightDraft } from './store'

// Give the edge enough pointer travel even when the real wire is sub-millimetre.
function travel(cross: number) {
  const d = Math.abs(cross)
  return Math.sign(cross) * (d <= 1 ? d * 68 : d <= 2 ? 68 + (d - 1) * 12 : 80 + (d - 2) * 55)
}
function at(y: number) {
  const d = Math.abs(y)
  return (
    Math.sign(y) * (d <= 68 ? d / 68 : d <= 80 ? 1 + (d - 68) / 12 : Math.min(3, 2 + (d - 80) / 55))
  )
}

// Project the local tangent at the picked support so dragging keeps its
// direction when the user orbits to the other side.
export function alongPointer(
  camera: Camera,
  size: { width: number; height: number },
  point: Vector3,
  paths: Vec3[][],
  world?: Matrix4,
) {
  const edges = paths.flatMap((points) =>
    points.slice(1).map((p, i) => ({ points: [points[i]!, p] })),
  )
  const { edge, nearest } = nearestSurfaceEdges(edges, point)[0]!
  const direction = new Vector3(...edge.points[1]!).sub(new Vector3(...edge.points[0]!)).normalize()
  const q = nearest.clone().addScaledVector(direction, 0.01)
  if (world) {
    q.applyMatrix4(world)
    nearest.applyMatrix4(world)
  }
  q.project(camera)
  const p = nearest.project(camera)
  const x = (q.x - p.x) * size.width * 50,
    y = (p.y - q.y) * size.height * 50
  const scale = Math.max(80, Math.hypot(x, y)) ** 2
  return (dx: number, dy: number) => (dx * x + dy * y) / scale
}

export function RailGrip({
  id,
  seat,
  side,
  paths,
}: {
  id: string
  seat: RailSeat
  side: number
  paths: Vec3[][]
}) {
  const { camera, size } = useThree()
  const run = seat.run ?? singleRail
  const move = (shift: number) => adjustRailSeat(id, { ...seat, run: { ...run, shift } })
  const set = (cross: number) => adjustRailSeat(id, { ...seat, cross })
  return (
    <SurfaceGrip
      along={{
        start: (point) => {
          const projected = alongPointer(camera, size, point, paths)
          return {
            move: (dx, dy) => move(run.shift + projected(dx, dy)),
            cancel: () => adjustRailSeat(id, seat),
          }
        },
        step: (key) =>
          move(
            key === 'Home'
              ? 0
              : key === 'End'
                ? 0
                : run.shift + (key === 'ArrowRight' ? 0.01 : -0.01),
          ),
      }}
      start={() => {
        const direction = Math.sign(seat.cross) || side
        return {
          move: (_: number, dy: number) => set(at(travel(seat.cross) + direction * dy)),
          cancel: () => set(seat.cross),
        }
      }}
      step={(key) => {
        const step = (key === 'ArrowUp' ? -1 : 1) * (Math.sign(seat.cross) || side)
        set(key === 'Home' ? 0 : key === 'End' ? 2.5 * side : at(travel(seat.cross) + step * 2))
      }}
    />
  )
}

const apply = (fn: () => void) => {
  try {
    fn()
  } catch (error) {
    useLightDraft.setState({ error: error instanceof Error ? error.message : String(error) })
  }
}

type Gesture = { move: (dx: number, dy: number) => void; cancel: () => void }
type Grip = { start: (point: Vector3) => Gesture; step: (key: string) => void }
export function FrameGrip({id,seat,paths}:{id:string;seat:FrameSeat;paths:Vec3[][]}) {
  const { camera,size }=useThree()
  const set=(v:number)=>adjustFrameSeat(id,{...seat,across:Math.max(0,Math.min(1,v))})
  return <SurfaceGrip frame
    start={point=>{
      const segments=paths.flatMap(path=>path.slice(1).map((p,i)=>({points:[path[i]!,p]})))
      const {edge}=nearestSurfaceEdges(segments,point)[0]!
      const screen=(p:Vector3)=>p.project(camera).multiply(new Vector3(size.width,-size.height,0))
      const a=screen(new Vector3(...edge.points[0]!)),b=screen(new Vector3(...edge.points[1]!))
      const dir=new Vector3(a.y-b.y,b.x-a.x,0).normalize()
      // For a single upper edge, down is inward. For a loop or jamb use
      // the rest of the contour to choose the inward screen normal.
      const center=segments.reduce((c,s)=>c.add(screen(new Vector3(...s.points[0]!))),new Vector3()).divideScalar(segments.length)
      if(segments.length===1 ? dir.y<0 : dir.dot(center.sub(a))<0)dir.negate()
      return {move:(dx,dy)=>set(seat.across+(dx*dir.x+dy*dir.y)/115), cancel:()=>adjustFrameSeat(id,seat)}
    }}
    step={key=>set(key==='Home'?0:key==='End'?1:seat.across+(['ArrowRight','ArrowDown'].includes(key)?.02:-.02))}
  />
}

export function SurfaceGrip({ along, frame, ...main }: Grip & { along?: Grip;frame?:boolean }) {
  const t = useText()
  const anchor = useRef<Group>(null)
  const line = useRef<HTMLDivElement>(null)
  const projected = useMemo(() => new Vector3(), [])
  useFrame(({ camera, size }) => {
    const stem = line.current,
      box = stem?.parentElement
    if (!anchor.current || !stem || !box) return
    const point = anchor.current.getWorldPosition(projected)
    const distance = point.distanceTo(camera.position)
    const { x, y, z } = point.project(camera)
    box.style.visibility =
      Math.abs(z) > 1 || Math.abs(x) > 1 || Math.abs(y) > 1 ? 'hidden' : 'visible'
    const scale =
      (size.height * camera.projectionMatrix.elements[5]! * 0.5) /
      ('isOrthographicCamera' in camera ? 1 : Math.max(0.01, distance))
    const reach = Math.min(185, Math.max(28, scale * 0.125 + 8))
    const below = (1 - y) * size.height * 0.5 < reach + 136
    box.style.flexDirection = below ? 'column-reverse' : 'column'
    box.style.transform = below ? 'translateY(50%)' : 'translateY(-50%)'
    stem.style.height = reach + 'px'
  })
  const drag = useRef<{ pointer: number; x: number; y: number; gesture: Gesture } | null>(null)
  useEffect(() => {
    const cancel = () => {
      const d = drag.current
      drag.current = null
      if (d) apply(d.gesture.cancel)
    }
    const key = (e: KeyboardEvent) => {
      if (!drag.current || e.key !== 'Escape') return
      e.preventDefault()
      e.stopImmediatePropagation()
      markToolCancelConsumed()
      cancel()
    }
    window.addEventListener('keydown', key, true)
    window.addEventListener('blur', cancel)
    return () => {
      window.removeEventListener('keydown', key, true)
      window.removeEventListener('blur', cancel)
    }
  }, [])
  return (
    <group ref={anchor}>
      <Html center zIndexRange={[32, 28]} style={{ pointerEvents: 'none' }}>
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            transform: 'translateY(-50%)',
          }}
        >
          <div style={{ display: 'flex', gap: 4 }}>
            {(along ? [main, along] : [main]).map(({ start, step }, index) => {
              const vertical = !!along && index === 0
              return (
                <button
                  key={vertical ? 'wrap' : 'slide'}
                  type="button"
                  data-rail-grip={vertical ? '' : undefined}
                  data-frame-grip={frame?'':undefined}
                  data-rim-grip={!along && !frame ? '' : undefined}
                  data-rail-slide={along && !vertical ? '' : undefined}
                  aria-label={
                    frame?t('沿框拖动整串','Slide across the frame'):vertical
                      ? t('上下拖动整串', 'Drag the strand vertically')
                      : along
                        ? t('沿杆拖动整串', 'Slide along the rail')
                        : t('沿边拖动整串', 'Drag along the rim')
                  }
                  title={
                    frame?t('向框内或框外拖动','Drag toward the inner or outer edge'):vertical
                      ? t('上下拖动，绕过横杆上沿', 'Drag vertically over the top rail')
                      : t('沿着轮廓拖动，移动整串灯位', 'Slide all lights along this contour')
                  }
                  style={{
                    pointerEvents: 'auto',
                    cursor: vertical ? 'ns-resize' : 'grab',
                    touchAction: 'none',
                    userSelect: 'none',
                    whiteSpace: 'nowrap',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 5,
                    background: '#fff',
                    border: '2px solid #0ba58b',
                    borderRadius: 20,
                    padding: '5px 11px',
                    fontSize: 13,
                    fontWeight: 600,
                    color: '#066453',
                    boxShadow: '0 2px 10px #142f3650',
                  }}
                  onPointerDown={(e) => {
                    if (e.button !== 0 || drag.current) return
                    e.preventDefault()
                    e.stopPropagation()
                    apply(() => {
                      if (!anchor.current) return
                      const gesture = start(anchor.current.getWorldPosition(new Vector3()))
                      e.currentTarget.setPointerCapture(e.pointerId)
                      drag.current = { pointer: e.pointerId, x: e.clientX, y: e.clientY, gesture }
                    })
                  }}
                  onPointerMove={(e) => {
                    const d = drag.current
                    if (!d || d.pointer !== e.pointerId) return
                    e.stopPropagation()
                    apply(() => d.gesture.move(e.clientX - d.x, e.clientY - d.y))
                  }}
                  onPointerUp={(e) => {
                    if (drag.current?.pointer !== e.pointerId) return
                    drag.current = null
                    swallowNextClick()
                    e.stopPropagation()
                  }}
                  onLostPointerCapture={(e) => {
                    const d = drag.current
                    if (d?.pointer === e.pointerId) {
                      drag.current = null
                      apply(d.gesture.cancel)
                    }
                  }}
                  onClick={(e) => e.stopPropagation()}
                  onKeyDown={(e) => {
                    const arrows = frame?['ArrowUp','ArrowDown','ArrowLeft','ArrowRight']:vertical ? ['ArrowUp', 'ArrowDown'] : ['ArrowLeft', 'ArrowRight']
                    if (![...arrows, 'Home', 'End'].includes(e.key)) return
                    e.preventDefault()
                    e.stopPropagation()
                    apply(() => step(e.key))
                  }}
                >
                  {frame?<Move size={15}/>:vertical ? <MoveVertical size={15} /> : <MoveHorizontal size={15} />}
                  {frame?t('贴框微调','Move on frame'):vertical
                    ? t('上下绕面', 'Wrap rail')
                    : along
                      ? t('沿杆移动', 'Slide rail')
                      : t('沿边拖动', 'Slide along')}
                </button>
              )
            })}
          </div>
          <div ref={line} style={{ height: 28, borderLeft: '1.5px dashed #0ba58b' }} />
          <div
            style={{
              width: 11,
              height: 11,
              marginBlock: -5,
              background: '#0ba58b',
              border: '2px solid white',
              borderRadius: 20,
              boxShadow: '0 0 0 1px #05554b',
            }}
          />
        </div>
      </Html>
    </group>
  )
}

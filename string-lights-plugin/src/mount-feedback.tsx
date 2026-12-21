'use client'
import { Html } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import { useRef } from 'react'
import { Vector3 } from 'three'
import type { Vec3 } from './schema'

export function GuideStroke({
  point,
  lines,
  area = false,
  outline = false,
  invalid = false,
  subtle = false,
  state,
}: {
  point: Vec3
  lines: Vec3[][]
  area?: boolean
  outline?: boolean
  invalid?: boolean
  subtle?: boolean
  state?: 'hover' | 'batch'
}) {
  const hover = state === 'hover',
    batch = state === 'batch'
  const group = useRef<SVGGElement>(null)
  const last = useRef('')
  useFrame(({ camera, size }) => {
    if (!group.current) return
    const anchor = new Vector3(...point).project(camera),
      v = new Vector3()
    let d = ''
    for (const run of lines) {
      let start = true
      for (const p of run) {
        v.fromArray(p).project(camera)
        if (v.z > 1 || v.z < -1) {
          start = true
          continue
        }
        const x = ((v.x - anchor.x) * size.width) / 2,
          y = ((anchor.y - v.y) * size.height) / 2
        d += (start ? 'M' : 'L') + x.toFixed(1) + ' ' + y.toFixed(1)
        start = false
      }
    }
    if (last.current === d) return
    last.current = d
    for (const path of group.current.children) path.setAttribute('d', d)
  })

  return (
    <Html
      position={point}
      zIndexRange={hover ? [32, 30] : [19, 15]}
      style={{ pointerEvents: 'none' }}
    >
      <svg
        data-light-guide={state ?? (invalid ? 'invalid' : outline ? 'outline' : 'draw')}
        width={1}
        height={1}
        aria-hidden="true"
        style={{ position: 'absolute', overflow: 'visible' }}
      >
        <g ref={group} fill="none" strokeLinecap="round" strokeLinejoin="round">
          <path
            fill={area ? '#62b7ff' : 'none'}
            fillOpacity={0.14}
            fillRule="evenodd"
            stroke="#102827"
            strokeOpacity={subtle ? 0.38 : 0.8}
            strokeWidth={hover ? 10 : batch ? 5 : subtle ? 3 : 7}
          />
          <path
            stroke={
              hover
                ? '#ffb02e'
                : batch
                  ? '#76ccff'
                  : invalid
                    ? '#ff482a'
                    : outline
                      ? '#62b7ff'
                      : '#27efad'
            }
            strokeWidth={hover ? 6 : batch ? 2.5 : area ? 2 : subtle ? 1.5 : 4}
            strokeDasharray={subtle ? '5 6' : undefined}
          />
          {hover && <path stroke="white" strokeWidth={2} strokeDasharray="4 12" />}
          {outline && !subtle && <path stroke="white" strokeWidth={4} strokeDasharray="0.5 16" />}
        </g>
        <circle
          r={state || subtle ? 0 : 5}
          fill="white"
          stroke={invalid ? '#e12a14' : outline ? '#1869c5' : '#047b69'}
          strokeWidth="2"
        />
      </svg>
    </Html>
  )
}

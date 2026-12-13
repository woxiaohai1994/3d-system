import type { WallNode } from '@pascal-app/core/schema'
import { z } from 'zod'

const vector = z.array(z.number().finite()).length(3)
const row = z.object({
  a: vector,
  b: vector,
  normal: vector,
  count: z.number().int().min(2).max(2048),
  offset: z.number().finite(),
})
export type Row = z.infer<typeof row>
export const washSettings = z.object({
  enabled: z.boolean().default(true),
  strength: z.number().min(0).max(5).default(1),
  distance: z.number().min(0.2).max(20).default(3.6),
  angle: z.number().min(5).max(150).default(52),
  palette: z.number().int().min(0).max(4).default(0),
  reverse: z.boolean().default(false),
  timed: z.boolean().default(false),
  rows: z.array(row).max(512).optional(),
})
export type WashSettings = z.infer<typeof washSettings>
export function wallRows(wall: WallNode, reverse: boolean): Row[] {
  const [x, z] = wall.start,
    [u, v] = wall.end
  const length = Math.hypot(u - x, v - z)
  if (length < 0.02) return []
  const sign = reverse ? -1 : 1
  const nx = ((z - v) / length) * sign,
    nz = ((u - x) / length) * sign
  const surface = (wall.thickness ?? 0.15) / 2
  const top = (wall.height ?? 2.8) - 0.12
  return [
    {
      a: [x + nx * surface, top, z + nz * surface],
      b: [u + nx * surface, top, v + nz * surface],
      normal: [nx, 0, nz],
      offset: 0.17,
      count: Math.min(2048, Math.max(2, 1 + Math.round(length / 0.48))),
    },
  ]
}

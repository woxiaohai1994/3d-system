import { z } from 'zod'

export const MAX_GUIDE_POINTS = 512
const coordinate = z.number().finite().min(-100000).max(100000)
const guideSchema = z
  .object({
    mode: z.enum(['path', 'loop', 'points']),
    points: z
      .array(z.tuple([coordinate, coordinate, coordinate]))
      .min(2)
      .max(MAX_GUIDE_POINTS),
  })
  .strict()
export type DecorationGuide = z.infer<typeof guideSchema>

// The named empty is a data carrier. Positions are already in the GLB scene
// frame, so no second axis conversion or marker transform is applied.
type Root = { name: string; userData: Record<string, unknown> }
export function readDecorationGuide(roots: readonly Root[]): DecorationGuide | null | undefined {
  const marker = roots.find((root) => root.name === 'OAK_LIGHTS')
  if (!marker) return undefined
  const raw = marker.userData.oakLights
  if (typeof raw !== 'string' || raw.length > 65536) return null
  try {
    const parsed = guideSchema.safeParse(JSON.parse(raw))
    if (!parsed.success) return null
    const { mode, points } = parsed.data
    const keys = points.map((p) => p.join(','))
    if (keys.some((key, i) => key === keys[i - 1])) return null
    if (mode === 'loop' && (new Set(keys).size < 3 || keys[0] === keys.at(-1))) return null
    if (mode === 'points' && new Set(keys).size !== keys.length) return null
    return parsed.data
  } catch {
    return null
  }
}

import { z } from 'zod'

const point = z.tuple([z.number().min(-1000).max(1000), z.number().min(-1000).max(1000)])
export const referencePlan = z
  .object({
    scale: z.enum(['estimated', 'dimensioned']),
    walls: z
      .array(z.object({ start: point, end: point }))
      .min(1)
      .max(150),
    rooms: z
      .array(z.object({ name: z.string().min(1).max(80), polygon: z.array(point).min(3).max(80) }))
      .max(80),
    openings: z
      .array(
        z.object({
          wall: z.number().int().nonnegative(),
          kind: z.enum(['door', 'window']),
          fraction: z.number().min(0).max(1),
          width: z.number().min(0.15).max(12),
        }),
      )
      .max(180),
  })
  .superRefine((plan, ctx) => {
    if (
      plan.walls.some((w) => Math.hypot(w.end[0] - w.start[0], w.end[1] - w.start[1]) < 0.05) ||
      plan.openings.some((o) => !plan.walls[o.wall])
    )
      ctx.addIssue({ code: 'custom', message: 'Invalid wall geometry or opening parent' })
  })
export type ReferencePlan = z.infer<typeof referencePlan>
export const photoDescription = z.object({
  style: z.string().max(500),
  furnishings: z
    .array(
      z.object({
        purpose: z.string().max(100),
        quantity: z.number().int().positive().max(150),
        placement: z.string().max(500),
      }),
    )
    .max(80),
  uncertainties: z.array(z.string().max(300)).max(20),
})

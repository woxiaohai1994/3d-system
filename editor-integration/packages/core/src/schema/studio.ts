import { z } from 'zod'

const point = z.looseObject({ t: z.number(), x: z.number(), z: z.number() })
const track = z.looseObject({
  id: z.string(),
  name: z.string(),
  duration: z.number().nonnegative(),
  frames: z.array(point).min(1),
  keys: z.array(point).optional(),
})
const performance = z.looseObject({
  actors: z.array(track),
  prop: track,
  plant: track,
  holder: z.string(),
})
const camera = z.looseObject({
  a: z.number(),
  b: z.number(),
  keys: z.array(point).min(1),
})
const material = camera.extend({ id: z.string(), take: z.string() })
const rig = z.looseObject({ id: z.string(), cam: camera })
export const StudioDocument = performance
  .extend({
    version: z.literal(1),
    duration: z.number().nonnegative(),
    rigs: z.array(rig),
    takes: z.record(z.string(), performance),
    shots: z.array(material),
    clips: z.array(z.looseObject({ a: z.number(), b: z.number(), shot: material })),
  })
  .superRefine((data, ctx) => {
    for (const shot of [...data.shots, ...data.clips.map((c) => c.shot)]) {
      if (!Object.hasOwn(data.takes, shot.take))
        ctx.addIssue({ code: 'custom', message: '素材缺少对应表演' })
    }
  })
export type StudioDocument = z.infer<typeof StudioDocument>

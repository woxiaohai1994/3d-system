import { z } from 'zod'

export const LightZoneRef = z.object({
  id: z.string().trim().min(1).max(64),
  label: z.string().trim().min(1).max(64),
  rule: z.enum(['wrap', 'scatter', 'attach', 'clip', 'stake']),
})

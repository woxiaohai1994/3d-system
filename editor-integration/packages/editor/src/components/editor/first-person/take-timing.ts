import type { Quaternion, Vector3 } from 'three'

export const TAKE_FPS = 30

type Motion = {
  time: number
  eye: { position: Vector3; rotation: Quaternion }
  activity: string
  busy: boolean
}

export function compactPauses<T extends Motion>(samples: T[]): T[] {
  // Compare against the start of a hold, not just the preceding frame. A slow
  // continuous pan must still survive, even if each individual step is tiny.
  const result: T[] = []
  let start = 0
  let removed = 0
  for (let i = 1; i <= samples.length; i++) {
    const a = samples[start]!
    const b = samples[i]
    if (
      b &&
      !a.busy &&
      !b.busy &&
      a.activity === b.activity &&
      a.eye.position.distanceToSquared(b.eye.position) < 0.0001 &&
      a.eye.rotation.angleTo(b.eye.rotation) < 0.005
    )
      continue
    const end = samples[i - 1]!.time
    const skip = end - a.time > 0.9 ? end - a.time - 0.32 : 0
    for (let j = start; j < i; j++) {
      const sample = samples[j]!
      const before = sample.time <= a.time + 0.16
      if (skip && !before && sample.time < end - 0.16) continue
      result.push({ ...sample, time: sample.time - removed - (before ? 0 : skip) })
    }
    removed += skip
    start = i
  }
  return result
}

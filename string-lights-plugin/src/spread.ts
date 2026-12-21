import type { Vec3 } from './schema'

// Incremental farthest-of-sample placement: the seed and surface determine the
// sequence. Cutting it shorter doesn't move any of the retained connections.
export function completeSteps<T>(steps: Generator<void, T>) {
  let result = steps.next()
  while (!result.done) result = steps.next()
  return result.value
}

export function spread<T extends { point: Vec3 }>(
  draw: () => T | undefined,
  target: number,
  distance: number,
  batch: number,
) {
  return completeSteps(spreadSteps(draw, target, distance, batch))
}

export function* spreadSteps<T extends { point: Vec3 }>(
  draw: () => T | undefined,
  target: number,
  distance: number,
  batch: number,
) {
  const chosen: T[] = []
  let best: T | undefined
  let gap = -1,
    tested = 0,
    trials = 0
  const budget = Math.max(160, target * batch * 6)
  while (chosen.length < target && trials++ < budget) {
    if (trials <= 4 || trials % 4 === 0) yield
    const next = draw()
    if (next) {
      const [x, y, z] = next.point
      let nearest = Infinity
      for (const other of chosen) {
        const p = other.point
        const d = (x - p[0]) ** 2 + (y - p[1]) ** 2 + (z - p[2]) ** 2
        nearest = Math.min(nearest, d)
        if (nearest <= gap) break
      }
      if (nearest > gap) {
        gap = nearest
        best = next
      }
      tested++
    }
    if (tested < batch && trials % 100 !== 0) continue
    if (best && gap >= distance * distance && gap > 1e-14) chosen.push(best)
    best = undefined
    tested = 0
    gap = -1
  }
  return chosen
}

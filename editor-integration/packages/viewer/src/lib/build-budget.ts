// R3F advances each canvas synchronously. Nested advances must restore their parent's deadline.
export const BUILD_BUDGET_MS = 8
let active: { start?: number } | undefined

export function advanceWithBuildBudget(advance: (time: number) => void, time: number) {
  const parent = active
  active = {}
  try {
    advance(time)
  } finally {
    active = parent
  }
}

export function buildStart(now = performance.now()) {
  return active ? (active.start ??= now) : now
}

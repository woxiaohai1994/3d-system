export type Stabilizer = 'off' | 'normal' | 'film'

// Integrate displacement, then follow the target with an exponential response.
// A decisive pan catches up faster than tremor. Residuals are never carried
// across a view change or a loss of focus.
export function gimbal() {
  let x = 0,
    y = 0
  return {
    push(dx: number, dy: number) {
      x += dx
      y += dy
    },
    clear() {
      x = y = 0
    },
    step(seconds: number, mode: Stabilizer) {
      const remaining = Math.hypot(x, y)
      if (remaining < 0.00001) {
        x = y = 0
        return null
      }
      const speed = (mode === 'film' ? 10 : 22) + Math.min(30, remaining * 85)
      const fraction = mode === 'off' ? 1 : 1 - Math.exp(-speed * Math.min(0.05, seconds))
      const dx = Math.max(-1, Math.min(1, x * fraction))
      const dy = Math.max(-1, Math.min(1, y * fraction))
      x -= dx
      y -= dy
      return { type: 'look' as const, x: dx, y: dy }
    },
  }
}

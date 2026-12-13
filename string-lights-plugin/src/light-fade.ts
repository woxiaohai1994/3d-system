export function lampLevel(theme: string | null | undefined) {
  if (theme == null || theme === 'night') return 1
  return theme === 'sunset' ? 0.68 : 0
}

// Retarget from the last rendered value, even when the user changes direction
// during the delay. Fixed-time capture samples the destination independently.
export function createLightFade(initial: number) {
  let from = initial,
    value = initial,
    target = initial,
    elapsed = 0,
    duration = 0
  return (next: number, delta: number) => {
    if (next !== target) {
      from = value
      target = next
      elapsed = value === 0 && next > 0 ? -0.32 : 0
      duration = next > value ? 1.08 : 0.78
    }
    if (value === target) return value
    elapsed += Math.min(delta, 0.065)
    const t = Math.max(0, elapsed / duration)
    value = t >= 1 ? target : from + (target - from) * t * t * (3 - 2 * t)
    return value
  }
}

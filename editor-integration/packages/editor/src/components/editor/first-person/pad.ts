export type PadMotion = {
  type: 'move'
  x: number
  y: number
  lift: number
  boost: boolean
  crouch: boolean
}
export type PadView = 'eye' | 'follow' | 'drone'
export type PadInput =
  | { type: 'view'; mode: PadView }
  | { type: 'controls'; hidden: boolean }
  | PadMotion
  | { type: 'look'; x: number; y: number }
  | { type: 'jump' | 'actor' | 'sit' | 'use' | 'alternate' | 'operate' | 'stop' }
export const still: PadMotion = { type: 'move', x: 0, y: 0, lift: 0, boost: false, crouch: false }

export function isPadInput(input: unknown): input is PadInput {
  if (!input || typeof input !== 'object' || !('type' in input)) return false
  const p = input as PadMotion | { type: string; x: number; y: number }
  if (p.type === 'look' || p.type === 'move') {
    if (![p.x, p.y].every((n) => Number.isFinite(n) && Math.abs(n) <= 1)) return false
    return (
      p.type === 'look' ||
      ('lift' in p &&
        [-1, 0, 1].includes(p.lift) &&
        typeof p.boost === 'boolean' &&
        typeof p.crouch === 'boolean')
    )
  }
  if (p.type === 'controls') return 'hidden' in p && typeof p.hidden === 'boolean'
  if (p.type === 'view')
    return 'mode' in p && (p.mode === 'eye' || p.mode === 'follow' || p.mode === 'drone')
  return ['jump', 'actor', 'sit', 'use', 'alternate', 'operate', 'stop'].includes(p.type)
}

// A single active walkthrough owns the input sink, regardless of how the pad is connected.
let sink: ((input: PadInput) => void) | undefined
export function bindPad(receive: typeof sink) {
  sink = receive
  return () => {
    if (sink === receive) sink = undefined
  }
}
export function sendPad(input: PadInput) {
  sink?.(input)
}

// NippleJS reports normalized Y pointing up, with raw deflection in force.
export function padStride(vector: { x: number; y: number }, force: number, running = false) {
  // Leave room to rest the thumb. Reach walking speed by mid-travel,
  // then keep a broad walking band before the sprint threshold.
  if (force <= 0.09) return { x: 0, y: 0, boost: false }
  const length = Math.hypot(vector.x, vector.y)
  if (!length) return { x: 0, y: 0, boost: false }
  const speed = Math.min(1, (force - 0.09) / 0.51)
  const boost = force >= (running ? 0.84 : 0.96)
  return { x: (vector.x / length) * speed, y: (vector.y / length) * speed, boost }
}

// Device rates are degrees/s about the phone's physical X and Y axes.
// Rotate into screen coordinates before integrating, including landscape-left.
export function gyroLook(beta: number, gamma: number, angle: number, seconds: number) {
  const rad = Math.PI / 180
  const sin = Math.sin(angle * rad),
    cos = Math.cos(angle * rad)
  const dt = Math.min(0.05, Math.max(0, seconds))
  const integrate = (v: number) =>
    Math.abs(v) < 0.45 ? 0 : Math.max(-1, Math.min(1, -v * rad * dt))
  return {
    type: 'look' as const,
    x: integrate(gamma * cos - beta * sin),
    y: integrate(beta * cos + gamma * sin),
  }
}

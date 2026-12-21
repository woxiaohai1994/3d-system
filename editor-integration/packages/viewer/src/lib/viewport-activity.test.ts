import { expect, test } from 'bun:test'
import { retainViewportFrames, runViewportFrames } from './viewport-activity'

test('two views sleep together, retain concurrent tasks, and resume once', async () => {
  const frames = new Map<number, FrameRequestCallback>()
  const timers = new Map<number, () => void>()
  let next = 0
  let focused = true
  const doc = Object.assign(new EventTarget(), { hidden: false, hasFocus: () => focused })
  const win = Object.assign(new EventTarget(), {
    requestAnimationFrame(cb: FrameRequestCallback) {
      frames.set(++next, cb)
      return next
    },
    cancelAnimationFrame: (id: number) => frames.delete(id),
    setTimeout(cb: () => void) {
      timers.set(++next, cb)
      return next
    },
    clearTimeout: (id: number) => timers.delete(id),
  })
  const child = new EventTarget()
  const old = ['document', 'window'].map((k) => Object.getOwnPropertyDescriptor(globalThis, k))
  Object.defineProperty(globalThis, 'document', { value: doc, configurable: true })
  Object.defineProperty(globalThis, 'window', { value: win, configurable: true })
  let starts = 0
  const resume = () => starts++
  const stop = runViewportFrames(() => {}, resume)
  const close = runViewportFrames(() => {}, resume, child as Window)
  const releases: Array<() => void> = []
  try {
    win.dispatchEvent(new Event('blur'))
    child.dispatchEvent(new Event('focus'))
    await Promise.resolve()
    expect(frames.size).toBe(2)
    expect(starts).toBe(2)
    focused = false
    child.dispatchEvent(new Event('blur'))
    await Promise.resolve()
    expect(frames.size).toBe(0)
    releases.push(retainViewportFrames(), retainViewportFrames())
    expect(frames.size).toBe(2)
    doc.hidden = true
    doc.dispatchEvent(new Event('visibilitychange'))
    expect(frames.size).toBe(0)
    expect(timers.size).toBe(2)
    releases[0]!()
    releases[0]!()
    expect(timers.size).toBe(2)
    releases[1]!()
    expect(timers.size).toBe(0)
    doc.hidden = false
    doc.dispatchEvent(new Event('visibilitychange'))
    expect(frames.size).toBe(0)
    focused = true
    child.dispatchEvent(new Event('focus'))
    win.dispatchEvent(new Event('pageshow'))
    await Promise.resolve()
    expect(frames.size).toBe(2)
    expect(starts).toBe(6)
  } finally {
    close()
    stop()
    for (const release of releases) release()
    for (const [index, key] of ['document', 'window'].entries()) {
      const descriptor = old[index]
      if (descriptor) Object.defineProperty(globalThis, key, descriptor)
      else Reflect.deleteProperty(globalThis, key)
    }
  }
  expect(frames.size + timers.size).toBe(0)
})

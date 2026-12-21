// The canvas and same-page secondary views share one document's focus. A
// focused child frame counts as working in that document, even after window.blur.
const observers = new Set<() => void>()
let pending = 0

function update() {
  for (const sync of observers) sync()
}

export function retainViewportFrames() {
  if (++pending === 1) update()
  let released = false
  return () => {
    if (released) return
    released = true
    if (--pending === 0) update()
  }
}

export function viewportActive() {
  return pending > 0 || (!document.hidden && document.hasFocus())
}

export function runViewportFrames(
  tick: FrameRequestCallback,
  onResume?: () => void,
  source: Window = window,
) {
  let mode: 'stopped' | 'display' | 'timer' = 'stopped'
  let handle = 0
  function cancel() {
    if (mode === 'display') window.cancelAnimationFrame(handle)
    if (mode === 'timer') window.clearTimeout(handle)
    mode = 'stopped'
  }
  function schedule() {
    if (mode === 'display') handle = window.requestAnimationFrame(frame)
    // Hidden documents can stop receiving rAF altogether. Only live work
    // can reach this branch. Use the same time origin across both clocks.
    if (mode === 'timer') handle = window.setTimeout(() => frame(performance.now()), 16)
  }
  function frame(now: number) {
    schedule()
    tick(now)
  }
  function sync() {
    if (!observers.has(sync)) return
    const next = !viewportActive() ? 'stopped' : document.hidden ? 'timer' : 'display'
    if (mode === next) return
    const resume = mode === 'stopped'
    cancel()
    mode = next
    if (resume) onResume?.()
    schedule()
  }
  function afterFocusChange() {
    queueMicrotask(update)
  }
  observers.add(sync)
  source.addEventListener('blur', afterFocusChange)
  source.addEventListener('focus', afterFocusChange)
  window.addEventListener('pageshow', sync)
  document.addEventListener('visibilitychange', sync)
  sync()
  return () => {
    observers.delete(sync)
    cancel()
    source.removeEventListener('blur', afterFocusChange)
    source.removeEventListener('focus', afterFocusChange)
    window.removeEventListener('pageshow', sync)
    document.removeEventListener('visibilitychange', sync)
  }
}

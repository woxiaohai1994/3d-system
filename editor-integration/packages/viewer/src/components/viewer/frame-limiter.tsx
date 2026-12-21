import { useThree } from '@react-three/fiber'
import { useLayoutEffect, useRef } from 'react'
import { advanceWithBuildBudget } from '../../lib/build-budget'
import { timeSpan } from '../../lib/perf-tracks'
import { retainViewportFrames, runViewportFrames } from '../../lib/viewport-activity'
import useViewer from '../../store/use-viewer'
import { useSceneAtmosphere } from './scene-atmosphere'

type FrameLimiterProps = {
  fps?: number
  paused?: boolean
}

export type FrameClock = {
  sample: (wallTimeMs: number, intervalMs: number) => number | null
  step: (seconds: number) => number
}

/**
 * Keeps R3F's manual clock monotonic while each limiter effect owns a fresh
 * wall-time baseline. The first rAF sample establishes that baseline instead
 * of treating the browser's process uptime as elapsed frame time.
 */
export function createFrameClock(initialTime = 0): FrameClock {
  let frameTime = initialTime
  let previousWallTime: number | null = null

  return {
    sample(wallTimeMs, intervalMs) {
      if (previousWallTime === null) {
        previousWallTime = wallTimeMs
        return null
      }

      const elapsedMs = wallTimeMs - previousWallTime
      if (elapsedMs <= 0 || elapsedMs < intervalMs) return null

      const remainderMs = intervalMs > 0 ? elapsedMs % intervalMs : 0
      frameTime += (elapsedMs - remainderMs) / 1000
      previousWallTime = wallTimeMs - remainderMs
      return frameTime
    },
    step(seconds) {
      frameTime += seconds
      return frameTime
    },
  }
}

// `?disable=draw` (see post-processing.tsx): the page renders no real frames,
// and Chromium's no-damage scheduler then throttles requestAnimationFrame to
// 1Hz on Linux (measured in the headless bake worker — every useFrame system
// ticked once per second and a heavy scene took 300+ seconds to settle). A
// plain timer is never throttled on a visible page, so drive the loop with
// setInterval instead of rAF when nothing is drawn.
const DRAW_DISABLED =
  typeof window !== 'undefined' &&
  new Set(
    (new URLSearchParams(window.location.search).get('disable') ?? '')
      .split(',')
      .map((s) => s.trim()),
  ).has('draw')

const FrameLimiter: React.FC<FrameLimiterProps> = ({ fps, paused = false }) => {
  const { advance, set, frameloop: initFrameloop } = useThree()
  const nextFrameTimeRef = useRef(0)
  const renderer = useThree((state) => state.gl)
  const size = useThree((state) => state.size)
  const atmosphere = useSceneAtmosphere()
  const warmupFrames = useRef(0)
  useLayoutEffect(() => {
    // The new sky and its post-processing pipeline can arrive one frame apart.
    warmupFrames.current = atmosphere ? 2 : 0
  }, [atmosphere])
  const dpr = useThree((state) => state.viewport.dpr)
  // Fully covered canvas (e.g. studio gallery) → stop advancing frames
  const renderPaused = useViewer((s) => s.renderPaused)
  const exporting = useViewer((s) => s.isExporting)
  useLayoutEffect(() => {
    if (exporting) return retainViewportFrames()
  }, [exporting])

  useLayoutEffect(() => {
    if (renderPaused || paused) return
    let clock = createFrameClock(nextFrameTimeRef.current)
    let stopFrames: (() => void) | undefined
    let timer: ReturnType<typeof setInterval> | null = null
    let sizeSynced = false
    const interval = fps && Number.isFinite(fps) && fps > 0 ? 1000 / fps : 0
    function syncSize() {
      if (sizeSynced) return
      renderer.setPixelRatio(dpr)
      renderer.setSize(size.width, size.height, false)
      sizeSynced = true
    }
    let waitingForGpu = false
    function resume() {
      waitingForGpu = false
    }
    function tick(t: DOMHighResTimeStamp) {
      if (waitingForGpu) return
      syncSize()
      const frameTime = clock.sample(t, interval)
      if (frameTime === null) return
      nextFrameTimeRef.current = frameTime
      timeSpan('frame-cpu', () => advanceWithBuildBudget(advance, frameTime))
      // Submitting more frames during cold shader compilation can block the
      // browser in writeBuffer. Only pace the first submissions, never normal playback.
      if (warmupFrames.current > 0) {
        warmupFrames.current--
        const queue = (renderer as unknown as { backend?: { device?: GPUDevice } }).backend?.device
          ?.queue
        if (queue) {
          waitingForGpu = true
          queue.onSubmittedWorkDone().then(resume, resume)
        }
      }
    }
    // Set frameloop to never, it will shut down the default render loop
    set({ frameloop: 'never' })
    if (DRAW_DISABLED) {
      const timerInterval = interval || 1000 / 50
      timer = setInterval(() => {
        const frameTime = clock.step(timerInterval / 1000)
        nextFrameTimeRef.current = frameTime
        timeSpan('frame-cpu', () => advanceWithBuildBudget(advance, frameTime))
      }, timerInterval)
    } else {
      stopFrames = runViewportFrames(tick, () => {
        clock = createFrameClock(nextFrameTimeRef.current)
      })
    }
    return () => {
      stopFrames?.()
      if (timer) clearInterval(timer)
      set({ frameloop: initFrameloop })
    }
  }, [
    advance,
    dpr,
    fps,
    initFrameloop,
    paused,
    renderPaused,
    renderer,
    set,
    size.height,
    size.width,
  ])

  return null
}

export default FrameLimiter

'use client'

import { mdiArrowCollapseDown, mdiHandBackRight, mdiHumanHandsup, mdiRunFast } from '@mdi/js'
import { useDrag } from '@use-gesture/react'
import {
  ArrowDown,
  ArrowUp,
  ChevronUp,
  Eye,
  EyeOff,
  Maximize,
  Minimize,
  Orbit,
  SlidersHorizontal,
  UserRound,
  X,
} from 'lucide-react'
import { type MouseEvent, type PointerEvent, useCallback, useEffect, useRef, useState } from 'react'
import type { WalkthroughInteract } from '../../../store/use-first-person-hud'
import { WalkthroughCrosshair } from '../../walkthrough-crosshair'
import { canUseFullscreen, enterFullscreen, standalone } from './fullscreen'
import { gimbal, type Stabilizer } from './gimbal'
import { interactionPulse } from './haptics'
import { motionBridge } from './native'
import { gyroLook, type PadInput, type PadView, padStride, still } from './pad'
import { usePadLayout } from './pad-layout'
import { useWalker } from './walker-state'

type Props = {
  drone: boolean
  send: (event: PadInput) => void
  onExit: () => void
  interact: WalkthroughInteract
  seated: boolean
  follow: boolean
  actor: string
}
const key =
  'pointer-events-auto inline-flex min-h-11 min-w-11 touch-none items-center justify-center gap-1 rounded-full border border-white/30 bg-zinc-950/55 text-sm font-medium text-white shadow-sm backdrop-blur-sm active:bg-white/35 aria-pressed:border-amber-200 aria-pressed:text-amber-200 disabled:opacity-40'
const action = key + ' flex-col gap-0 text-xs'

// Secondary fingers don't reliably synthesize click. Act on contact and
// retain click for keyboard and assistive technology activation only.
function press(run: () => void) {
  return {
    onPointerDown(event: PointerEvent<HTMLButtonElement>) {
      if (event.button === 0) run()
    },
    onClick(event: MouseEvent<HTMLButtonElement>) {
      if (event.detail === 0) run()
    },
  }
}

function Glyph({ path, size = 24 }: { path: string; size?: number }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="currentColor">
      <path d={path} />
    </svg>
  )
}

function useGimbal(send: Props['send'], mode: Stabilizer) {
  const [filter] = useState(gimbal)
  const frame = useRef(0)
  const clear = useCallback(() => {
    cancelAnimationFrame(frame.current)
    frame.current = 0
    filter.clear()
  }, [filter])
  useEffect(() => {
    window.addEventListener('blur', clear)
    document.addEventListener('visibilitychange', clear)
    return () => {
      window.removeEventListener('blur', clear)
      document.removeEventListener('visibilitychange', clear)
      clear()
    }
  }, [clear, send, mode])
  const pan = useCallback(
    (delta: Extract<PadInput, { type: 'look' }>) => {
      if (document.hidden) return
      if (mode === 'off') {
        send(delta)
        return
      }
      filter.push(delta.x, delta.y)
      if (frame.current) return
      let previous = performance.now() - 8
      const tick = (time: number) => {
        const next = filter.step(Math.max(0.004, (time - previous) / 1000), mode)
        previous = time
        if (next) send(next)
        frame.current = next ? requestAnimationFrame(tick) : 0
      }
      frame.current = requestAnimationFrame(tick)
    },
    [filter, mode, send],
  )
  return { pan, clear }
}

function useGyro(send: (event: ReturnType<typeof gyroLook>) => void, paused: boolean) {
  const [active, setActive] = useState(false)
  const [notice, setNotice] = useState('')
  useEffect(() => {
    if (!notice) return
    const id = setTimeout(() => setNotice(''), 3800)
    return () => clearTimeout(id)
  }, [notice])
  useEffect(() => {
    if (!active || paused) return
    const bridge = motionBridge()
    let prev = 0
    const fail = () => {
      setActive(false)
      setNotice('未收到陀螺仪数据，请检查权限或滑动转向')
    }
    let timeout = window.setTimeout(fail, bridge ? 30000 : 3000)
    const sample = (x: number | null, y: number | null, t: number) => {
      if (
        document.hidden ||
        x == null ||
        y == null ||
        !Number.isFinite(x) ||
        !Number.isFinite(y) ||
        !Number.isFinite(t)
      )
        return
      if (timeout) {
        clearTimeout(timeout)
        timeout = 0
      }
      const dt = prev && t - prev < 0.25 ? t - prev : 0
      prev = t
      const angle = window.screen.orientation?.angle ?? window.orientation ?? 0
      const delta = gyroLook(x, y, angle, dt)
      if (delta.x || delta.y) send(delta)
    }
    function read(event: DeviceMotionEvent) {
      const rate = event.rotationRate
      if (rate) sample(rate.beta, rate.gamma, event.timeStamp / 1000)
    }
    const native = (event: Event) => {
      const [x, y, t] = (event as CustomEvent).detail
      sample(x, y, t)
    }
    const pause = () => {
      prev = 0
      if (bridge) bridge.postMessage(document.hidden ? 'stop' : 'start')
    }
    if (bridge) {
      window.addEventListener('oakRate', native)
      window.addEventListener('oakUnavailable', fail)
      if (!document.hidden) bridge.postMessage('start')
    } else window.addEventListener('devicemotion', read)
    document.addEventListener('visibilitychange', pause)
    return () => {
      clearTimeout(timeout)
      bridge?.postMessage('stop')
      window.removeEventListener('devicemotion', read)
      window.removeEventListener('oakRate', native)
      window.removeEventListener('oakUnavailable', fail)
      document.removeEventListener('visibilitychange', pause)
    }
  }, [active, send, paused])
  async function toggle() {
    if (active) {
      setActive(false)
      return
    }
    if (motionBridge()) {
      setNotice('')
      setActive(true)
      return
    }
    if (!window.isSecureContext) {
      setNotice('已连接电脑。请用「栎庭漫游」扫码，或通过受信任的 HTTPS 开启陀螺仪。')
      return
    }
    if (!window.DeviceMotionEvent) {
      setNotice('浏览器不支持陀螺仪，请滑动转向')
      return
    }
    const motion = DeviceMotionEvent as typeof DeviceMotionEvent & {
      requestPermission?: () => Promise<string>
    }
    try {
      if (motion.requestPermission && (await motion.requestPermission()) !== 'granted') {
        setNotice('未获得运动传感器权限')
        return
      }
      setNotice('')
      setActive(true)
    } catch {
      setNotice('无法启用陀螺仪，请检查浏览器权限')
    }
  }
  return { active, notice, toggle }
}

export function TouchControls({ drone, send, onExit, interact, seated, follow, actor }: Props) {
  const { editing, panel, position, bind, layout, open } = usePadLayout(drone)
  const { pan, clear } = useGimbal(send, layout.mode)
  const reconnecting = useWalker((s) => s.reconnecting)
  const hidden = useWalker((s) => s.controlsHidden)
  useEffect(
    () => () => {
      useWalker.setState({ controlsHidden: false })
    },
    [],
  )
  const paused = editing || reconnecting
  const gyro = useGyro(pan, paused)
  useEffect(() => {
    clear()
  }, [drone, follow, paused, clear])
  const current: PadView = drone ? 'drone' : follow ? 'follow' : 'eye'
  const views = { eye: '第一人称', follow: '第三人称', drone: '无人机视角' } as const
  const choose = (mode: PadView) => {
    if (mode === current) return
    if (drone || mode === 'drone') reset()
    send({ type: 'view', mode })
  }
  const [pulse] = useState(interactionPulse)
  const haptics = useWalker((s) => s.haptics)
  const target = !drone && interact ? (interact.target ?? interact.label) : ''
  useEffect(() => {
    if (editing || !haptics || document.hidden || (!navigator.vibrate && !motionBridge())) return
    if (!target) {
      pulse('', performance.now())
      return
    }
    const timer = setTimeout(() => {
      if (!document.hidden && pulse(target, performance.now())) {
        const bridge = motionBridge()
        if (bridge) bridge.postMessage('pulse')
        else navigator.vibrate(22)
      }
    }, 90)
    return () => clearTimeout(timer)
  }, [target, haptics, pulse, editing])
  const [fullscreen, setFullscreen] = useState<boolean>()
  const [homeGuide, setHomeGuide] = useState(false)
  const [screenNotice, setScreenNotice] = useState('')
  useEffect(() => {
    if (standalone()) return
    const sync = () => setFullscreen(!!document.fullscreenElement)
    sync()
    document.addEventListener('fullscreenchange', sync)
    return () => document.removeEventListener('fullscreenchange', sync)
  }, [])
  useEffect(() => {
    if (!screenNotice) return
    const id = setTimeout(() => setScreenNotice(''), 3000)
    return () => clearTimeout(id)
  }, [screenNotice])
  const zone = useRef<HTMLDivElement>(null)
  const input = useRef({ ...still })
  const [crouch, setCrouch] = useState(false)
  const home = useRef<HTMLDivElement>(null)
  const [strideLabel, setStrideLabel] = useState('')
  const [size, setSize] = useState(0)
  useEffect(() => {
    const el = home.current
    if (!el) return
    const measure = () => setSize(el.clientWidth)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  const publish = useCallback(() => {
    send({ ...input.current, boost: input.current.boost && !input.current.crouch })
  }, [send])
  const reset = useCallback(() => {
    input.current = { ...still }
    setStrideLabel('')
    setCrouch(false)
    send({ type: 'stop' })
  }, [send])
  useEffect(() => {
    const target = zone.current
    if (!target || !size || seated || paused) return
    let disposed = false
    let joystick: ReturnType<typeof import('nipplejs').create> | undefined
    // The factory binds browser events on import. Load it only for an active touch surface.
    import('nipplejs').then(({ create }) => {
      if (disposed) return
      joystick = create({
        zone: target,
        mode: 'dynamic',
        dynamicPage: true,
        size,
        fadeTime: 100,
        maxNumberOfJoysticks: 1,
        color: { front: 'white', back: 'rgba(12,14,18,.47)' },
      })
      joystick.on('move', ({ data }) => {
        const stride = padStride(data.vector, data.force, input.current.boost)
        Object.assign(input.current, stride)
        setStrideLabel(
          stride.boost
            ? drone
              ? '加速'
              : '冲刺'
            : data.force <= 0.09
              ? '停'
              : drone
                ? '飞行'
                : data.force < 0.4
                  ? '慢走'
                  : '行走',
        )
        publish()
      })
      joystick.on('end', () => {
        Object.assign(input.current, { x: 0, y: 0, boost: false })
        setStrideLabel('')
        publish()
      })
    })
    return () => {
      disposed = true
      joystick?.destroy()
      reset()
    }
  }, [publish, seated, reset, size, drone, paused])
  useEffect(() => {
    if (reconnecting) return reset()
    if (seated) reset()
    const id = setInterval(() => {
      const { x, y, lift, crouch } = input.current
      if (x || y || lift || crouch) publish()
    }, 160)
    window.addEventListener('blur', reset)
    document.addEventListener('visibilitychange', reset)
    window.addEventListener('orientationchange', reset)
    return () => {
      clearInterval(id)
      window.removeEventListener('blur', reset)
      document.removeEventListener('visibilitychange', reset)
      window.removeEventListener('orientationchange', reset)
      reset()
    }
  }, [publish, reset, seated, reconnecting])

  const look = useDrag(
    ({ delta: [dx, dy], active }) => {
      if (!active || reconnecting) return
      const limit = (v: number) => Math.max(-1, Math.min(1, v * 0.005))
      pan({ type: 'look', x: limit(dx), y: limit(dy) })
    },
    { threshold: 2, pointer: { touch: false, capture: true } },
  )
  const lift = useDrag(({ active, args: [direction] }) => {
    if (reconnecting) return
    input.current.lift = active ? direction : 0
    publish()
  })
  const changeCrouch = () => {
    input.current.crouch = !input.current.crouch
    setCrouch(input.current.crouch)
    publish()
  }
  return (
    <div
      className="pointer-events-auto absolute inset-0 z-50 touch-none select-none overflow-hidden text-white"
      style={{ WebkitTouchCallout: 'none' }}
      data-arranging={editing || undefined}
      {...bind}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div
        role="group"
        aria-label="滑动转向"
        className="absolute inset-0 flex touch-none flex-col items-center justify-center gap-2 text-zinc-400"
        {...(editing ? {} : look())}
      />
      <div
        ref={zone}
        role="group"
        aria-label={layout.right ? '右侧移动区' : '左侧移动区'}
        style={{
          left: layout.right ? '50%' : 0,
          opacity: hidden ? 0 : (layout.buttons.stick?.opacity ?? 100) / 100,
        }}
        className={
          'absolute inset-y-0 left-0 w-1/2 touch-none [&_.back]:border [&_.back]:border-white/50 [&_.front]:shadow-lg ' +
          (seated || editing ? 'pointer-events-none' : '')
        }
      />
      {panel}
      {!editing && (
        <button
          type="button"
          className={key + ' absolute z-10 px-3 text-xs'}
          style={{
            right: 'calc(14px + env(safe-area-inset-right))',
            top: 'calc(62px + env(safe-area-inset-top))',
          }}
          onClick={() => {
            if (input.current.lift) {
              input.current.lift = 0
              publish()
            }
            useWalker.setState({ controlsHidden: !hidden })
            send({ type: 'controls', hidden: !hidden })
          }}
        >
          {hidden ? <Eye size={16} /> : <EyeOff size={16} />}
          {hidden ? '显示操作' : '隐藏操作'}
        </button>
      )}
      {!hidden && !drone && <WalkthroughCrosshair interact={interact} />}
      <div
        className={
          'pointer-events-none absolute inset-0 flex flex-col justify-between ' +
          (hidden ? 'invisible' : '')
        }
        style={{
          padding:
            'calc(10px + env(safe-area-inset-top)) calc(14px + env(safe-area-inset-right)) max(24px,calc(8px + env(safe-area-inset-bottom))) calc(14px + env(safe-area-inset-left))',
        }}
      >
        <div
          className={'flex items-center gap-2 max-[410px]:gap-1 ' + (editing ? 'invisible' : '')}
        >
          <button
            type="button"
            aria-label="操控设置"
            className={
              key +
              ' order-2 max-[370px]:absolute max-[370px]:left-[calc(70px+env(safe-area-inset-left))] max-[370px]:top-[calc(64px+env(safe-area-inset-top))]'
            }
            onClick={() => {
              reset()
              open()
            }}
          >
            <SlidersHorizontal size={18} />
          </button>
          <button aria-label="退出" type="button" className={key} onClick={onExit}>
            <X size={19} />
          </button>
          {fullscreen !== undefined && (
            <button
              type="button"
              className={key}
              aria-label={fullscreen ? '退出全屏' : '全屏'}
              onClick={() => {
                if (!canUseFullscreen()) {
                  reset()
                  setHomeGuide(true)
                  return
                }
                const toggle = fullscreen ? document.exitFullscreen() : enterFullscreen()
                void toggle.catch(() => setScreenNotice('浏览器未允许切换全屏'))
              }}
            >
              {fullscreen ? <Minimize size={18} /> : <Maximize size={18} />}
            </button>
          )}
          <div className="mr-auto">
            {strideLabel && !seated && (
              <span
                className={
                  'flex items-center gap-1 whitespace-nowrap rounded-full max-[460px]:absolute max-[460px]:left-32 max-[460px]:top-[calc(4rem+env(safe-area-inset-top))] bg-zinc-950/55 px-2 py-1.5 text-xs max-[360px]:px-1 max-[360px]:[&>svg]:hidden ' +
                  (strideLabel === '冲刺' || strideLabel === '加速'
                    ? 'text-amber-200'
                    : 'text-white')
                }
              >
                {drone ? <ArrowUp size={16} /> : <Glyph path={mdiRunFast} size={18} />}
                {crouch ? '蹲行' : strideLabel}
              </span>
            )}
          </div>
          <div
            className="pointer-events-auto hidden rounded-full border border-white/30 bg-zinc-950/55 p-0.5 min-[600px]:flex min-[680px]:absolute min-[680px]:left-1/2 min-[680px]:-translate-x-1/2"
            role="group"
            aria-label="切换视角"
          >
            {(Object.keys(views) as PadView[]).map((mode) => (
              <button
                type="button"
                key={mode}
                className="min-h-10 rounded-full px-3 text-sm aria-pressed:bg-white aria-pressed:text-zinc-950"
                aria-pressed={current === mode}
                {...press(() => choose(mode))}
              >
                {views[mode]}
              </button>
            ))}
          </div>
          <select
            aria-label="选择视角"
            value={current}
            onChange={(e) => choose(e.target.value as PadView)}
            className={key + ' w-[108px] px-1.5 min-[600px]:hidden'}
          >
            {(Object.keys(views) as PadView[]).map((mode) => (
              <option key={mode} value={mode}>
                {views[mode]}
              </option>
            ))}
          </select>
          {drone ? (
            <span aria-hidden="true" className="w-11" />
          ) : (
            <button
              type="button"
              aria-label="换人"
              title={actor}
              className={key}
              disabled={seated}
              {...press(() => send({ type: 'actor' }))}
            >
              <UserRound size={19} />
            </button>
          )}
          <button
            type="button"
            className={key}
            aria-label="陀螺仪"
            aria-pressed={gyro.active}
            onClick={gyro.toggle}
          >
            <Orbit size={21} />
          </button>
        </div>
        {!editing && !strideLabel && !screenNotice && !gyro.notice && (
          <div className="absolute top-[calc(66px+env(safe-area-inset-top))] left-1/2 -translate-x-1/2 rounded-full bg-zinc-950/75 px-3 py-1.5 text-xs whitespace-nowrap max-[420px]:top-[calc(116px+env(safe-area-inset-top))]">
            {seated ? '滑动转向' : layout.right ? '右侧移动 · 左侧转向' : '左侧移动 · 右侧转向'}
          </div>
        )}
        {(screenNotice || gyro.notice) && (
          <span
            role="status"
            className="absolute top-[calc(66px+env(safe-area-inset-top))] left-1/2 w-max max-w-[65vw] -translate-x-1/2 rounded-xl bg-zinc-950/90 px-3 py-2 text-sm"
          >
            {screenNotice || gyro.notice}
          </span>
        )}
        {homeGuide && (
          <div className="pointer-events-auto absolute inset-0 z-10 grid place-items-center bg-black/60 px-6">
            <div
              role="dialog"
              aria-label="全屏使用"
              className="grid max-w-xs gap-3 rounded-2xl bg-zinc-900 p-5 text-sm"
            >
              <strong>全屏使用</strong>
              <p>
                此浏览器不支持整页全屏。在 iPhone 的 Safari
                点「分享」→「添加到主屏幕」，打开「作为网页 App 打开」，从新图标进入。
              </p>
              <p className="text-zinc-300">请保持本次电脑配对。主机断开后需重新扫码。</p>
              <button type="button" className={key} onClick={() => setHomeGuide(false)}>
                返回漫游
              </button>
            </div>
          </div>
        )}
        <div
          className={'flex items-end justify-between ' + (layout.right ? 'flex-row-reverse' : '')}
        >
          <div
            ref={home}
            {...position('stick')}
            aria-label="移动摇杆"
            role="group"
            className="relative mb-2 mx-1 size-[clamp(124px,41vmin,192px)] shrink-0 min-[500px]:mx-[5vw]"
          >
            {!strideLabel && (!seated || editing) && (
              <div className="absolute bottom-full left-1/2 mb-1 flex -translate-x-1/2 flex-col items-center rounded-full bg-zinc-950/45 px-2 py-1 text-white">
                {drone ? <ArrowUp size={20} /> : <Glyph path={mdiRunFast} size={21} />}
              </div>
            )}
            {!strideLabel && (!seated || editing) && (
              <div className="grid size-full place-items-center rounded-full border border-white/35 bg-black/30 shadow-inner">
                {[0, 90, 180, 270].map((deg) => (
                  <div
                    key={deg}
                    className="absolute inset-1 flex justify-center text-white/75"
                    style={{ transform: 'rotate(' + deg + 'deg)' }}
                  >
                    <ChevronUp size={19} />
                  </div>
                ))}
                <div className="grid size-[69%] place-items-center rounded-full border border-dashed border-white/30">
                  <div className="size-[72%] rounded-full border border-white/50 bg-white/40 shadow-md" />
                </div>
              </div>
            )}
          </div>
          <div
            {...(drone || editing ? {} : look())}
            className="relative h-36 w-[140px] shrink-0 touch-none min-[500px]:mx-5 min-[500px]:w-44"
          >
            {!drone && interact?.alternate && !editing && (
              <button
                type="button"
                className={key + ' absolute right-20 top-1 px-3 whitespace-nowrap'}
                {...press(() => send({ type: 'alternate' }))}
              >
                {interact.alternate}
              </button>
            )}
            {!drone && interact?.operate && !editing && (
              <button
                type="button"
                className={key + ' absolute right-0 top-2 max-w-[74px] px-2'}
                {...press(() => send({ type: 'operate' }))}
              >
                <span className="truncate">{interact.operate}</span>
              </button>
            )}
            {!drone && (interact || editing) && (
              <button
                {...position('use')}
                disabled={interact?.hint}
                type="button"
                className={key + ' absolute right-0 bottom-[152px] max-w-[155px] px-3'}
                {...press(() => send({ type: 'use' }))}
              >
                <Glyph path={mdiHandBackRight} size={18} />
                <span className="truncate">
                  {interact ? [interact.verb, interact.label].filter(Boolean).join(' ') : '交互'}
                </span>
              </button>
            )}
            {drone ? (
              <>
                <button
                  {...position('up')}
                  type="button"
                  aria-label="升"
                  className={action + ' absolute right-2 top-0 size-16'}
                  {...lift(1)}
                >
                  <ArrowUp size={26} />升
                </button>
                <button
                  {...position('down')}
                  type="button"
                  aria-label="降"
                  className={action + ' absolute right-2 bottom-0 size-16'}
                  {...lift(-1)}
                >
                  <ArrowDown size={26} />降
                </button>
              </>
            ) : (
              <>
                {(!seated || editing) && (
                  <button
                    {...position('jump')}
                    type="button"
                    className={action + ' absolute right-0 top-0 size-[72px]'}
                    {...press(() => send({ type: 'jump' }))}
                  >
                    <Glyph path={mdiHumanHandsup} size={30} />
                    跳跃
                  </button>
                )}
                {(!seated || editing) && (
                  <button
                    {...position('crouch')}
                    type="button"
                    className={action + ' absolute right-5 bottom-0 size-16'}
                    aria-pressed={crouch}
                    {...press(changeCrouch)}
                  >
                    <Glyph path={mdiArrowCollapseDown} />
                    {crouch ? '起身' : '下蹲'}
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

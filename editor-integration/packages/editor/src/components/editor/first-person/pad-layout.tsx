import { type CSSProperties, type PointerEvent, useEffect, useRef, useState } from 'react'
import type { Stabilizer } from './gimbal'

const labels = {
  stick: '移动摇杆',
  jump: '跳跃',
  crouch: '蹲下',
  use: '交互',
  up: '上升',
  down: '下降',
}
type Control = keyof typeof labels
type Item = { x?: number; y?: number; size?: number; opacity?: number }
type Layout = { buttons: Partial<Record<Control, Item>>; right: boolean; mode: Stabilizer }
const initial: Layout = { buttons: {}, right: false, mode: 'normal' }
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v))
function load(key: string): Layout {
  try {
    // Each QR opens a different port, so per-origin localStorage loses the layout.
    const value = document.cookie
      .split('; ')
      .find((s) => s.startsWith(key + '='))
      ?.slice(key.length + 1)
    if (!value) return initial
    const layout = JSON.parse(decodeURIComponent(value))
    if (
      !layout.buttons ||
      !['off', 'normal', 'film'].includes(layout.mode) ||
      typeof layout.right !== 'boolean'
    )
      return initial
    for (const item of Object.values(layout.buttons) as Item[]) {
      if (!item || Object.values(item).some((v) => !Number.isFinite(v))) return initial
    }
    return layout
  } catch {
    return initial
  }
}

const chip =
  'min-h-10 rounded-full px-3 text-sm whitespace-nowrap aria-pressed:bg-white aria-pressed:text-zinc-950'
export function usePadLayout(drone: boolean) {
  const [editing, edit] = useState(false)
  const [key, setKey] = useState('')
  const [saved, setSaved] = useState(initial)
  const [draft, update] = useState(initial)
  const [selected, select] = useState<Control>('stick')
  const [area, setArea] = useState<DOMRect>()
  const field = useRef<HTMLDivElement>(null)
  const drag = useRef<{ id: number; dx: number; dy: number; control: Control } | undefined>(
    undefined,
  )
  const layout = editing ? draft : saved
  const item = layout.buttons[selected] ?? {}
  const change = (control: Control, patch: Item) =>
    update((prev) => ({
      ...prev,
      buttons: { ...prev.buttons, [control]: { ...prev.buttons[control], ...patch } },
    }))
  useEffect(() => {
    const el = field.current!
    function measure() {
      const next = window.innerWidth >= window.innerHeight ? 'oakWide' : 'oakTall'
      setKey(next)
      setArea(el.getBoundingClientRect())
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    window.addEventListener('resize', measure)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', measure)
    }
  }, [])
  useEffect(() => {
    if (key) setSaved(load(key))
    edit(false)
  }, [key, drone])
  const position = (id: Control) => {
    const spec = layout.buttons[id] ?? {}
    const size = clamp(spec.size ?? 100, 80, 140) / 100
    const style: CSSProperties = { opacity: clamp(spec.opacity ?? 100, 35, 100) / 100 }
    if (id === 'stick')
      style.width = style.height = 'clamp(100px,' + 41 * size + 'vmin,' + 192 * size + 'px)'
    else style.scale = size
    if (area && spec.x !== undefined && spec.y !== undefined) {
      const stick = clamp(0.41 * Math.min(innerWidth, innerHeight) * size, 100, 192 * size) / 2
      const radius = id === 'stick' ? stick : (id === 'jump' ? 36 : id === 'use' ? 22 : 32) * size
      const w = id === 'use' ? 78 * size : radius
      const left = layout.right ? area.width / 2 : 0
      const x = clamp(
        area.width * spec.x,
        id === 'stick' ? left + w : w,
        id === 'stick' ? left + area.width / 2 - w : area.width - w,
      )
      Object.assign(style, {
        position: 'fixed',
        margin: 0,
        right: 'auto',
        bottom: 'auto',
        left: area.left + x,
        top: area.top + clamp(area.height * spec.y, radius, area.height - radius),
        translate: '-50% -50%',
      })
    }
    if (editing) {
      style.pointerEvents = 'auto'
      style.outline = selected === id ? '3px solid #ffcf66' : '1px solid white'
      style.borderRadius = '100%'
    }
    return { 'data-pad': id, style }
  }
  function start(e: PointerEvent<HTMLDivElement>) {
    if (!editing || !area) return
    const button = (e.target as Element).closest<HTMLElement>('[data-pad]')
    if (!button) return
    e.stopPropagation()
    e.preventDefault()
    const control = button.dataset.pad as Control
    select(control)
    const box = button.getBoundingClientRect()
    drag.current = {
      id: e.pointerId,
      control,
      dx: e.clientX - box.left - box.width / 2,
      dy: e.clientY - box.top - box.height / 2,
    }
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  function move(e: PointerEvent<HTMLDivElement>) {
    const d = drag.current
    if (!editing || !area || !d || d.id !== e.pointerId) return
    e.stopPropagation()
    change(d.control, {
      x: clamp((e.clientX - d.dx - area.left) / area.width, 0, 1),
      y: clamp((e.clientY - d.dy - area.top) / area.height, 0, 1),
    })
  }
  const panel = (
    <>
      <div
        ref={field}
        className="pointer-events-none absolute"
        style={{
          inset:
            'calc(env(safe-area-inset-top) + 64px) calc(env(safe-area-inset-right) + 12px) calc(env(safe-area-inset-bottom) + 10px) calc(env(safe-area-inset-left) + 12px)',
        }}
      />
      {editing && (
        <div
          role="dialog"
          aria-label="操控设置"
          className="pointer-events-auto absolute z-20 flex max-w-full flex-wrap items-center justify-center gap-1 rounded-2xl border border-white/20 bg-zinc-950/95 p-1.5 text-sm shadow-xl"
          style={{
            top: 'calc(env(safe-area-inset-top) + 6px)',
            left: 'calc(env(safe-area-inset-left) + 8px)',
            right: 'calc(env(safe-area-inset-right) + 8px)',
          }}
        >
          <span className="px-2">云台防抖</span>
          {(['off', 'normal', 'film'] as const).map((mode, i) => (
            <button
              key={mode}
              type="button"
              className={chip}
              aria-pressed={draft.mode === mode}
              onClick={() => update({ ...draft, mode })}
            >
              {['关', '标准', '柔和'][i]}
            </button>
          ))}
          <button
            type="button"
            className={chip}
            onClick={() => {
              const buttons = { ...draft.buttons }
              for (const id of Object.keys(buttons) as Control[]) {
                const b = buttons[id]
                if (b?.x !== undefined) buttons[id] = { ...b, x: 1 - b.x }
              }
              update({ ...draft, buttons, right: !draft.right })
            }}
          >
            左右互换
          </button>
          <button type="button" className={chip} onClick={() => update(initial)}>
            重置
          </button>
          <button type="button" className={chip} onClick={() => edit(false)}>
            取消
          </button>
          <button
            type="button"
            className={chip + ' bg-amber-200 text-black'}
            onClick={() => {
              setSaved(draft)
              document.cookie =
                key +
                '=' +
                encodeURIComponent(JSON.stringify(draft)) +
                '; Path=/phone; SameSite=Strict; Max-Age=31536000'
              edit(false)
            }}
          >
            保存
          </button>
          <div className="flex w-full flex-wrap items-center justify-center gap-2 text-xs">
            <span className="text-amber-200">拖动调整 · {labels[selected]}</span>
            {(['size', 'opacity'] as const).map((k) => (
              <label key={k} className="flex min-h-9 items-center gap-1">
                {k === 'size' ? '大小' : '不透明度'}
                <input
                  type="range"
                  className="w-[min(22vw,125px)] accent-amber-200"
                  min={k === 'size' ? 80 : 35}
                  max={k === 'size' ? 140 : 100}
                  value={item[k] ?? 100}
                  onChange={(e) => change(selected, { [k]: Number(e.target.value) })}
                />
                <span className="w-8 tabular-nums">{item[k] ?? 100}%</span>
              </label>
            ))}
          </div>
        </div>
      )}
    </>
  )
  return {
    editing,
    panel,
    position,
    layout,
    open: () => {
      update(saved)
      select('stick')
      edit(true)
    },
    bind: {
      onPointerDownCapture: start,
      onPointerMoveCapture: move,
      onLostPointerCapture: () => {
        drag.current = undefined
      },
    },
  }
}

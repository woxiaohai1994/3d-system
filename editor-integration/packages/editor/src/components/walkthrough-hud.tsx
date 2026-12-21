'use client'

import { Eye, EyeOff, Mouse } from 'lucide-react'
import type { ReactNode } from 'react'
import { useI18n } from '../i18n'
import type { WalkthroughInteract } from '../store/use-first-person-hud'
import { useWalker } from './editor/first-person/walker-state'

import { WalkthroughCrosshair } from './walkthrough-crosshair'

export type { WalkthroughInteract } from '../store/use-first-person-hud'
export { WalkthroughCrosshair }

export type WalkthroughHudProps = {
  floorLabel?: string | null
  zoneLabel?: string | null
  interact?: WalkthroughInteract
  hints?: [string, string][]
  actor?: string
  onUse?: () => void
  onAlternate?: () => void
  onOperate?: () => void
  suspended?: boolean
  onExit?: () => void
  children?: ReactNode
}

export function WalkthroughHud({
  floorLabel,
  zoneLabel,
  interact = null,
  suspended = false,
  onExit,
  hints,
  actor,
  onUse,
  onAlternate,
  onOperate,
  children,
}: WalkthroughHudProps) {
  const { t: uiText } = useI18n()

  const hidden = useWalker((s) => s.controlsHidden)
  const kbdClass =
    'rounded border border-white/30 bg-white/10 px-1.5 py-0.5 font-sans text-xs font-medium'
  const toggle = (
    <button
      type="button"
      className="pointer-events-auto inline-flex min-h-9 items-center gap-1.5 rounded-full bg-zinc-950/80 px-3 text-xs text-white hover:bg-zinc-950"
      aria-label={uiText(hidden ? 'Show controls' : 'Hide controls')}
      aria-keyshortcuts="U"
      onClick={() => useWalker.setState({ controlsHidden: !hidden })}
    >
      {hidden ? <Eye size={15} /> : <EyeOff size={15} />}
      <kbd className={kbdClass}>U</kbd>
      {uiText(hidden ? 'Show controls' : 'Hide controls')}
    </button>
  )
  if (hidden) return <div className="absolute right-4 bottom-4 z-30">{toggle}</div>
  const wall = interact?.target?.startsWith('wall:')
  return (
    <div className="dark pointer-events-none absolute inset-0 z-30 text-white">
      <div className="absolute inset-x-2 top-4 flex flex-col items-center gap-2">
        {children}
        {(actor || floorLabel || zoneLabel) && (
          <div className="rounded-full bg-zinc-950/75 px-3 py-1 text-xs">
            {[actor, floorLabel, zoneLabel].filter(Boolean).join(' · ')}
          </div>
        )}
      </div>
      <WalkthroughCrosshair interact={interact} />
      {interact && (
        <div className="absolute top-1/2 left-1/2 mt-6 flex max-w-[94vw] -translate-x-1/2 items-center gap-2 rounded-full bg-zinc-950/90 px-3 py-1.5 text-sm whitespace-nowrap">
          {wall && <span>{uiText('At the exterior wall')}</span>}
          {interact.hint ? (
            <span role="status">{interact.verb}</span>
          ) : (
            <button
              type="button"
              onClick={onUse}
              className="pointer-events-auto flex min-h-8 min-w-0 items-center gap-1.5 rounded-full bg-white px-3 font-medium text-zinc-950 hover:bg-zinc-200"
              aria-label={[interact.verb, interact.label].filter(Boolean).join(' ')}
            >
              <kbd className="rounded border border-black/20 px-1.5 text-xs">E</kbd>
              <span className="truncate">
                {interact.verb} {interact.label}
              </span>
            </button>
          )}
          {interact.alternate && (
            <button
              className="pointer-events-auto flex min-h-8 items-center gap-2 px-1"
              type="button"
              onClick={onAlternate}
            >
              <kbd className={kbdClass}>F</kbd>
              {interact.alternate}
            </button>
          )}
          {interact.operate && (
            <button
              className="pointer-events-auto flex min-h-8 items-center gap-2 px-1"
              type="button"
              onClick={onOperate}
            >
              <kbd className={kbdClass}>G</kbd>
              {interact.operate}
            </button>
          )}
        </div>
      )}
      <div className="absolute inset-x-3 bottom-4 flex flex-col items-center gap-2 text-sm">
        <div className="flex max-w-full flex-wrap items-center justify-center gap-x-4 gap-y-2 rounded-xl bg-zinc-950/85 px-4 py-2.5">
          <span className="flex items-center gap-1.5">
            <Mouse size={15} />
            {uiText('Drag to look')}
          </span>
          {hints?.map(([key, label]) => (
            <span key={key} className="inline-flex items-center gap-1.5 whitespace-nowrap">
              <kbd className={kbdClass}>{key}</kbd>
              {label}
            </span>
          ))}
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2 text-xs">
          <span className="flex min-h-9 items-center rounded-full bg-zinc-950/80 px-3">
            {uiText(suspended ? 'Click the scene or press P to resume' : 'P to pause')}
          </span>
          {toggle}
          <button
            type="button"
            className="pointer-events-auto flex min-h-9 items-center gap-1.5 rounded-full bg-zinc-950/80 px-3 hover:bg-zinc-950"
            onClick={onExit}
          >
            <kbd className={kbdClass}>Esc</kbd>
            {uiText('to exit')}
          </button>
        </div>
      </div>
    </div>
  )
}

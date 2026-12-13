'use client'

import { nodeRegistry, type ToolOption } from '@pascal-app/core'
import { useSyncExternalStore } from 'react'
import { useI18n } from '../../../i18n'
import { previewField } from '../../../lib/component-preview'
import { triggerSFX } from '../../../lib/sfx-bus'
import { cn } from '../../../lib/utils'
import { ComponentThumbnail } from './component-thumbnail'

const ALWAYS_VISIBLE = {
  subscribe: () => () => {},
  value: () => true,
}

function ToolOptionRow({
  kind,
  option,
  onSelect,
  getChoiceThumbnail,
  active = true,
}: {
  kind: string
  option: ToolOption
  onSelect?: (option: ToolOption, value: string) => void
  getChoiceThumbnail?: (option: ToolOption, value: string) => string | undefined
  active?: boolean
}) {
  const { label: localize } = useI18n()
  const visibility = option.visible ?? ALWAYS_VISIBLE
  const visible = useSyncExternalStore(visibility.subscribe, visibility.value, visibility.value)
  const value = useSyncExternalStore(option.subscribe, option.value, option.value)
  const visual = previewField(nodeRegistry.get(kind), option.id)
  if (
    !visible ||
    (!active &&
      !visual &&
      !option.choices.some((choice) => getChoiceThumbnail?.(option, choice.value)))
  )
    return null

  const activeChoice = active ? option.choices.find((choice) => choice.value === value) : undefined
  return (
    <div className="flex flex-col gap-2">
      <div className="px-0.5 font-medium text-muted-foreground text-xs">
        {localize(option.label)}
      </div>
      <div
        className="grid gap-1.5"
        style={{
          gridTemplateColumns: `repeat(${Math.min(option.choices.length, 3)}, minmax(0, 1fr))`,
        }}
      >
        {option.choices.map((choice) => {
          const selected = active && choice.value === value
          const thumbnail = getChoiceThumbnail?.(option, choice.value)
          return (
            <button
              aria-pressed={selected}
              className={cn(
                'rounded-lg px-2 py-2 text-center font-medium text-xs transition-colors',
                selected
                  ? 'bg-primary/10 text-primary ring-1 ring-primary/50'
                  : 'bg-muted/40 text-muted-foreground hover:bg-muted hover:text-foreground',
              )}
              key={choice.value}
              onClick={() => {
                triggerSFX('sfx:menu-click')
                option.set(choice.value)
                onSelect?.(option, choice.value)
              }}
              onMouseEnter={() => triggerSFX('sfx:menu-hover')}
              type="button"
            >
              {(thumbnail || visual) && (
                <ComponentThumbnail
                  alt=""
                  className={cn(
                    'mx-auto mb-1 size-14 object-contain',
                    !selected && 'opacity-70 grayscale',
                  )}
                  preview={visual ? { type: kind, [option.id]: choice.value } : undefined}
                  src={thumbnail}
                />
              )}
              {localize(choice.label)}
            </button>
          )
        })}
      </div>
      {activeChoice?.description ? (
        <p className="px-0.5 text-[11px] text-muted-foreground leading-relaxed">
          {localize(activeChoice.description)}
        </p>
      ) : null}
    </div>
  )
}

/**
 * The pick-one option rows a kind declares via `def.toolOptions` (e.g. the
 * roof's 'Create from: Draw / Room'), for whichever sidebar the host mounts
 * it in — the standalone Build tab and the community Build sidebar both get
 * every kind's options with no per-kind wiring. Renders nothing for kinds
 * without options. Selecting a choice only writes the kind's own state;
 * hosts that want selection to also arm the tool pass `onSelect`.
 */
export function ToolOptionsPanel({
  kind,
  className,
  onSelect,
  getChoiceThumbnail,
  active = true,
}: {
  kind: string | null | undefined
  className?: string
  onSelect?: (option: ToolOption, value: string) => void
  getChoiceThumbnail?: (option: ToolOption, value: string) => string | undefined
  active?: boolean
}) {
  const options = (kind ? nodeRegistry.get(kind)?.toolOptions : undefined) ?? []
  if (!kind || options.length === 0) return null
  return (
    <div className={cn('flex flex-col gap-3', className)}>
      {options.map((option) => (
        <ToolOptionRow
          kind={kind}
          active={active}
          getChoiceThumbnail={getChoiceThumbnail}
          key={option.id}
          onSelect={onSelect}
          option={option}
        />
      ))}
    </div>
  )
}

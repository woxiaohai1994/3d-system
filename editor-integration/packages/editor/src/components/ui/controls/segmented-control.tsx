'use client'

import { useContext } from 'react'
import { useI18n } from '../../../i18n'
import { segmentedField } from '../../../lib/component-preview'
import { cn } from '../../../lib/utils'
import { ComponentStyleCard, InspectorKind } from './component-thumbnail'

interface SegmentedControlProps<T extends string> {
  value: T
  onChange: (value: T) => void
  options: { label: React.ReactNode; value: T }[]
  className?: string
  disabled?: boolean
  mixed?: boolean
}

export function SegmentedControl<T extends string>({
  value,
  onChange,
  options,
  className,
  disabled = false,
  mixed = false,
}: SegmentedControlProps<T>) {
  const { label: localize } = useI18n()
  const kind = useContext(InspectorKind)
  const field = segmentedField(
    kind,
    options.map((o) => o.value),
  )
  if (kind && field && options.every((o) => typeof o.label === 'string')) {
    return (
      <div
        className="grid gap-1.5 px-1 py-1"
        style={{
          gridTemplateColumns: `repeat(${Math.min(options.length, 4)}, minmax(0,1fr))`,
        }}
      >
        {options.map((o) => (
          <ComponentStyleCard
            key={o.value}
            name={localize(String(o.label))}
            disabled={disabled}
            selected={!mixed && value === o.value}
            onClick={() => onChange(o.value)}
            preview={{ type: kind, [field]: o.value }}
          />
        ))}
      </div>
    )
  }
  return (
    <div
      className={cn(
        'flex h-9 w-full items-center rounded-lg border border-border/50 bg-[#2C2C2E] p-[3px]',
        disabled && 'opacity-60',
        className,
      )}
    >
      {options.map((option) => {
        const isSelected = !mixed && value === option.value
        return (
          <button
            className={cn(
              'relative flex h-full flex-1 items-center justify-center rounded-md font-medium text-xs transition-all duration-200',
              isSelected
                ? 'bg-[#3e3e3e] text-foreground shadow-sm ring-1 ring-border/50'
                : 'text-muted-foreground hover:bg-white/5 hover:text-foreground',
              disabled && 'cursor-not-allowed hover:bg-transparent hover:text-muted-foreground',
            )}
            disabled={disabled}
            key={option.value}
            onClick={() => onChange(option.value)}
            type="button"
          >
            <span className="relative z-10 flex items-center gap-1.5">
              {typeof option.label === 'string' ? localize(option.label) : option.label}
            </span>
          </button>
        )
      })}
    </div>
  )
}

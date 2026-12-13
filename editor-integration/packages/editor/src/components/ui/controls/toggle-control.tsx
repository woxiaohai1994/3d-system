'use client'

import { Check } from 'lucide-react'
import { useI18n } from '../../../i18n'
import { cn } from '../../../lib/utils'

interface ToggleControlProps {
  label: string
  checked: boolean
  onChange: (checked: boolean) => void
  className?: string
  disabled?: boolean
  mixed?: boolean
}

export function ToggleControl({
  label,
  checked,
  onChange,
  className,
  mixed = false,
  disabled = false,
}: ToggleControlProps) {
  const { label: localize } = useI18n()
  return (
    <label
      className={cn(
        'group flex h-10 w-full cursor-pointer items-center justify-between rounded-lg border border-border/50 bg-[#2C2C2E] px-3 text-sm transition-colors hover:bg-[#3e3e3e]',
        'gap-3 has-[:focus-visible]:ring-1 has-[:focus-visible]:ring-ring',
        disabled && 'cursor-not-allowed opacity-40',
        className,
      )}
    >
      <input
        type="checkbox"
        className="sr-only"
        checked={checked}
        disabled={disabled}
        ref={el=>{if(el)el.indeterminate=mixed}}
        onChange={event=>onChange(event.currentTarget.checked)}
        onKeyDown={event=>{
          if(event.key==='Enter'){ event.preventDefault(); onChange(!checked) }
        }}
      />
      <span className="min-w-0 truncate select-none text-muted-foreground transition-colors group-hover:text-foreground">
        {localize(label)}
      </span>

      <span
        className={cn(
          'flex h-5 w-5 shrink-0 items-center justify-center rounded-[4px] border transition-all duration-200',
          mixed
            ? 'border-muted-foreground/70 bg-black/20 text-muted-foreground'
            : checked
              ? 'border-primary bg-primary text-primary-foreground'
              : 'border-border bg-black/20 text-transparent group-hover:border-muted-foreground',
        )}
      >
        {mixed ? (
          <span className="h-0.5 w-2.5 rounded-full bg-current" />
        ) : (
          <Check className="h-3.5 w-3.5" strokeWidth={3} />
        )}
      </span>
    </label>
  )
}

'use client'
import { useScene } from '@pascal-app/core'
import { Clapperboard } from 'lucide-react'
import { create } from 'zustand'
import { useI18n } from '../../i18n'

export const useStudio = create(() => ({ open: false as boolean }))
export function StudioButton() {
  const zh = useI18n().locale === 'zh-CN'
  const readOnly = useScene((s) => s.readOnly)
  const open = useStudio((s) => s.open)
  return (
    <button
      type="button"
      disabled={readOnly}
      aria-pressed={open}
      className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-border bg-background/90 px-2.5 text-xs text-muted-foreground shadow-2xl backdrop-blur-md hover:bg-accent disabled:opacity-40"
      onClick={() => useStudio.setState({ open: true })}
    >
      <Clapperboard aria-hidden size={14} />
      {zh ? '片场' : 'Studio'}
    </button>
  )
}

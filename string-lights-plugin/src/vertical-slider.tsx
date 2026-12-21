'use client'
import { useRef, useState } from 'react'
import { useText } from './controls'
import { LightSlider } from './light-slider'

// A batch lift is relative to the original reference height. Always calculate
// from pointer-down, even when a preview has already changed the draft.
export function VerticalSlider({
  height,
  relative = false,
  move,
}: {
  height: number
  relative?: boolean
  move: (dy: number, live: boolean) => void
}) {
  const t = useText()
  const [base] = useState(() => (relative ? height : 0))
  const start = useRef<number | null>(null)
  const value = (height - base) * 100
  const slide = (cm: number, live: boolean) => {
    const origin = start.current ?? height
    start.current = live ? origin : null
    move(base + cm / 100 - origin, live)
  }
  return (
    <LightSlider
      label={relative ? t('整体升降', 'Vertical offset') : t('安装高度', 'Mount height')}
      unit="cm"
      min={Math.min(relative ? -100 : 0, Math.floor(value))}
      max={Math.max(relative ? 100 : 500, Math.ceil(value))}
      step={0.1}
      precision={1}
      value={value}
      onChange={(v) => slide(v, true)}
      onCommit={(v) => slide(v, false)}
    />
  )
}

'use client'

import { useI18n } from '@pascal-app/editor/i18n'
import { resolveCdnUrl } from '@pascal-app/viewer'
import { useState } from 'react'
import type { BulbHead } from './appearance'

export function ModelThumbnail({
  src,
  head,
  label,
  lens,
  fixture,
}: {
  src?: string
  head?: BulbHead
  fixture?: string
  label: string
  lens?: 'clear' | 'frost' | 'facet'
}) {
  const { locale } = useI18n()
  const [failed, setFailed] = useState<string>()
  if (src && src !== failed)
    return (
      <img
        src={resolveCdnUrl(src) ?? src}
        alt={label}
        loading="lazy"
        className="h-full w-full object-contain p-3"
        onError={() => setFailed(src)}
      />
    )
  if (!head)
    return (
      <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
        {locale === 'zh-CN' ? '暂无预览' : 'No preview'}
      </div>
    )

  const file =
    head === 'c9'
      ? 'c9-' +
        (lens ?? 'facet') +
        (fixture === 'stake' ? '-pin' : fixture === 'clip' ? '-clip' : '')
      : head
  return (
    <img src={'/lamps/' + file + '.webp'} alt={label} className="h-full w-full object-contain" />
  )
}

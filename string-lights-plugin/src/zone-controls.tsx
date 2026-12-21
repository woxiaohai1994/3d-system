'use client'

import type { AnyNode } from '@pascal-app/core'
import { useText } from './controls'
import { startHostInstall } from './host-install'
import { readLightZones } from './light-zones'
import { type LightSettings } from './schema'
import { previewZone } from './zone-install'

type Zone = NonNullable<LightSettings['lightZone']>
const labels = {
  wrap: ['缠绕', 'Wrap'],
  scatter: ['随机', 'Scatter'],
  attach: ['附着', 'Attach'],
  clip: ['夹住', 'Clip'],
  stake: ['地插', 'Stake'],
} as const

export function ZoneButtons({
  host,
  current,
  onError,
}: {
  host: AnyNode
  current?: Zone
  onError: (message: string) => void
}) {
  const t = useText()
  const zones = readLightZones(host)
  if (!zones.length) return null
  return (
    <div className="space-y-2">
      <div className="text-xs font-medium">
        {current ? t('布灯部位', 'Light placement') : t('选择部位装灯', 'Install on')}
      </div>
      <div className="grid grid-cols-2 gap-2">
        {zones.map((zone) => (
          <button
            type="button"
            key={zone.id}
            data-install-zone={zone.id}
            aria-pressed={current?.id === zone.id}
            className="flex min-h-10 min-w-0 items-center justify-center gap-1 rounded-lg border border-border bg-secondary px-2 py-1 text-xs hover:bg-accent aria-pressed:border-violet-400 aria-pressed:bg-violet-400/15"
            onClick={() => {
              if (current?.id === zone.id) return
              onError('')
              try {
                if (current) previewZone(host.id, zone.id)
                else startHostInstall(host.id, zone.id)
              } catch (e) {
                onError(e instanceof Error ? e.message : String(e))
              }
            }}
          >
            <span className="truncate font-medium" title={zone.label}>
              {zone.label}
            </span>
            <span className="shrink-0 text-muted-foreground">
              {t(labels[zone.rule][0], labels[zone.rule][1])}
            </span>
          </button>
        ))}
      </div>
    </div>
  )
}

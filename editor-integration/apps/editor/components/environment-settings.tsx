'use client'

import { WeatherChoices } from '@environment/atmosphere/controls'
import EnvironmentPanel from '@environment/panel'
import { ParameterRange } from '@environment/parameter-range'
import { useEnvironmentStore } from '@environment/store'
import { type SiteNode, useLiveNodeOverrides, useScene } from '@pascal-app/core'
import { useI18n } from '@pascal-app/editor/i18n'
import { MAX_ENVIRONMENT_BRIGHTNESS, normalizeEnvironmentBrightness } from '@pascal-app/viewer'
import { useCallback, useEffect, useRef } from 'react'

import { EnvironmentAdvanced } from './environment-advanced'
import { beginAtmosphereDrag } from './project-environment'

function EnvironmentBrightness({ site, readOnly }: { site: SiteNode; readOnly: boolean }) {
  const { t } = useI18n()
  const dragging = useRef(false)
  const preview = useLiveNodeOverrides((s) => s.get(site.id)?.environmentBrightness)
  const value = normalizeEnvironmentBrightness(preview ?? site.metadata.environmentBrightness)

  const cancel = useCallback(() => {
    if (!dragging.current) return
    dragging.current = false
    useLiveNodeOverrides.getState().clearFields(site.id, ['environmentBrightness'])
  }, [site.id])

  useEffect(() => {
    if (readOnly) cancel()
    return cancel
  }, [cancel, readOnly])

  function change(next: number) {
    const scene = useScene.getState()
    const current = scene.nodes[site.id]
    if (scene.readOnly || current?.type !== 'site') return
    const environmentBrightness = normalizeEnvironmentBrightness(next)
    if (dragging.current) {
      useLiveNodeOverrides.getState().set(site.id, { environmentBrightness })
    } else if (
      environmentBrightness !==
      normalizeEnvironmentBrightness(current.metadata.environmentBrightness)
    ) {
      scene.updateNode(site.id, { metadata: { ...current.metadata, environmentBrightness } })
    }
  }

  return (
    <fieldset
      data-brightness-preview=""
      disabled={readOnly}
      className="min-w-0 disabled:opacity-50"
      onPointerDownCapture={(event) => {
        if (event.target instanceof HTMLInputElement && event.target.type === 'range') {
          dragging.current = true
        }
      }}
      onPointerUpCapture={(event) => {
        if (!dragging.current) return
        const next = useLiveNodeOverrides.getState().get(site.id)?.environmentBrightness
        cancel()
        if (typeof next === 'number') change(next)
        // The editor ignores history shortcuts while an input has focus.
        if (event.target instanceof HTMLInputElement) event.target.blur()
      }}
      onPointerCancel={cancel}
      onLostPointerCapture={cancel}
    >
      <ParameterRange
        label={t('Environment brightness')}
        min={0}
        max={MAX_ENVIRONMENT_BRIGHTNESS}
        step={0.1}
        precision={1}
        unit="×"
        value={value}
        onChange={change}
      />
    </fieldset>
  )
}

function GroundSnow({ site, readOnly }: { site: SiteNode; readOnly: boolean }) {
  const { t } = useI18n()
  const enabled = useEnvironmentStore((s) => s.environmentEnabled)
  const falling = useEnvironmentStore(
    (s) => s.weatherSettings.snow > 0 || s.weatherSettings.rain > 0,
  )
  if (!enabled) return null
  const label = t('Ground snow cover')
  // The native weather layer owns all surface overlays during precipitation.
  if (falling) {
    return (
      <div className="flex min-h-9 min-w-0 items-center justify-between gap-3 text-xs">
        <span>{label}</span>
        <span className="text-sidebar-foreground/60">{t('Follows precipitation')}</span>
      </div>
    )
  }
  const cover = Number(site.metadata.snowCover) || 0
  return (
    <fieldset disabled={readOnly} className="min-w-0 disabled:opacity-50">
      <WeatherChoices
        label={label}
        value={cover}
        choices={[...new Set([0, 0.56, 1, cover])]
          .sort((a, b) => a - b)
          .map((value) => ({
            label: `${Math.round(value * 100)}%`,
            value,
            max: value,
          }))}
        onChange={(snowCover) => {
          const scene = useScene.getState()
          const current = scene.nodes[site.id]
          if (!scene.readOnly && current?.type === 'site' && snowCover !== cover) {
            scene.updateNode(site.id, { metadata: { ...current.metadata, snowCover } })
          }
        }}
      />
    </fieldset>
  )
}

export default function EnvironmentSettings() {
  const site = useScene((s) => s.nodes[s.rootNodeIds[0]!])
  const readOnly = useScene((s) => s.readOnly)
  const drag = useRef<{ pointer: number; finish: (commit: boolean) => void } | null>(null)
  const finish = useCallback((pointer: number, commit: boolean) => {
    const active = drag.current
    if (active?.pointer !== pointer) return
    drag.current = null
    active.finish(commit)
  }, [])
  useEffect(() => {
    if (!site?.id || readOnly) return
    return () => {
      if (drag.current) finish(drag.current.pointer, false)
    }
  }, [finish, site?.id, readOnly])
  if (site?.type !== 'site') return <EnvironmentPanel />
  return (
    <div
      className="contents"
      role="presentation"
      onPointerDownCapture={(event) => {
        const input = event.target
        if (
          drag.current ||
          !event.isPrimary ||
          event.button !== 0 ||
          !(input instanceof HTMLInputElement) ||
          input.type !== 'range' ||
          input.closest('[data-brightness-preview]') ||
          useEnvironmentStore.getState().activeSection !== 'atmosphere'
        )
          return
        const end = beginAtmosphereDrag(site.id)
        if (end) {
          drag.current = { pointer: event.pointerId, finish: end }
          input.setPointerCapture(event.pointerId)
        }
      }}
      onPointerUp={(event) => finish(event.pointerId, true)}
      onPointerCancel={(event) => finish(event.pointerId, false)}
      onLostPointerCapture={(event) => finish(event.pointerId, false)}
    >
      <EnvironmentPanel
        atmosphere={{
          sky: <EnvironmentBrightness site={site} readOnly={readOnly} />,
          advanced: <EnvironmentAdvanced key={site.id} site={site} readOnly={readOnly} />,
          weather: <GroundSnow site={site} readOnly={readOnly} />,
        }}
      />
    </div>
  )
}

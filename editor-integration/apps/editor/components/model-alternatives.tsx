'use client'

import { type ItemNode, useScene } from '@pascal-app/core'
import { PanelSection } from '@pascal-app/editor'
import { useI18n } from '@pascal-app/editor/i18n'
import { resolveCdnUrl } from '@pascal-app/viewer'
import { useState } from 'react'
import { changeFinish, finishChoices } from '@/lib/backlot/oak-materials'
import { componentChoices, replaceComponent } from '@/lib/backlot/replace-component'
import type { ModelRecord } from '@/lib/model-assets/contracts'
import { oakSources } from '@/lib/model-assets/oak-library'

export function ModelFinishes({ node }: { node: ItemNode }) {
  const { locale } = useI18n()
  const variants = finishChoices(node.asset.src)
  if (variants.length < 2) return null
  return (
    <div className="flex items-center gap-2 overflow-x-auto py-1">
      <span className="shrink-0 text-xs">{locale === 'en' ? 'Finishes' : '材质'}</span>
      {variants.map((key, i) => (
        <button
          key={key}
          type="button"
          className="h-10 w-10 shrink-0 rounded-md border bg-cover bg-center hover:border-primary"
          style={{ backgroundImage: `url(${oakSources.get(key)!.asset.thumbnail})` }}
          title={(locale === 'en' ? 'Finish ' : '材质 ') + (i + 1)}
          aria-label={(locale === 'en' ? 'Finish ' : '材质 ') + (i + 1)}
          onClick={() => changeFinish(node.id, key)}
        />
      ))}
    </div>
  )
}

export function ModelAlternatives({ node, records }: { node: ItemNode; records: ModelRecord[] }) {
  const { locale } = useI18n()
  const [error, setError] = useState('')
  const readOnly = useScene((s) => s.readOnly)
  if (readOnly) return null
  const choices = componentChoices(node, records)
  return (
    <>
      {choices.some((r) => r.id !== node.asset.id) && (
        <PanelSection title={locale === 'en' ? 'Replace model' : '更换款式'}>
          <div className="grid max-h-56 grid-cols-3 gap-1.5 overflow-y-auto overscroll-contain px-1 pt-1">
            {choices.map((r) => {
              const selected = r.id === node.asset.id
              const name =
                locale === 'en' && r.metadata.englishName ? r.metadata.englishName : r.metadata.name
              return (
                <button
                  type="button"
                  key={r.id}
                  title={name}
                  aria-pressed={selected}
                  className="flex min-w-0 flex-col items-center gap-1 rounded-lg border border-border/60 bg-muted/30 p-1 text-xs hover:bg-accent aria-pressed:border-orange-400 aria-pressed:bg-orange-400/10"
                  onClick={() => {
                    setError('')
                    if (selected) return
                    try {
                      replaceComponent(useScene.getState(), node.id, r)
                    } catch (e) {
                      setError(e instanceof Error ? e.message : String(e))
                    }
                  }}
                >
                  <img
                    className="h-14 w-full rounded object-contain"
                    src={resolveCdnUrl(r.asset.thumbnail) || undefined}
                    loading="lazy"
                    alt=""
                    draggable={false}
                  />
                  <span className="line-clamp-2 w-full break-words text-center leading-tight">
                    {name}
                  </span>
                </button>
              )
            })}
          </div>
          {error && (
            <p role="alert" className="p-2 text-xs text-red-500">
              {error}
            </p>
          )}
        </PanelSection>
      )}
      <ModelFinishes node={node} />
    </>
  )
}

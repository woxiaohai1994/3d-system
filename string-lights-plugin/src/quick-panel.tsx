'use client'
import { type AnyNodeId, useScene } from '@pascal-app/core'
import { useEditor } from '@pascal-app/editor'
import { useViewer } from '@pascal-app/viewer'
import { useState } from 'react'
import { type BulbHead, bulbHead } from './appearance'
import { updateLight } from './commands'
import { useText } from './controls'
import { beginLightDrawing, finishLightDrawing } from './drawing-session'
import { installOnHost, mountLabels } from './quick-install'
import { bulbLook, bulbStyles, mountKind, quickRope } from './quick-layout'
import { isStringLight, LIGHT_KIND, type StringLightNode } from './schema'
import { type QuickMode, useLightDraft } from './store'

const row = { display: 'flex', gap: 5, marginTop: 6 }
const button = 'flex-1 rounded-md border border-border px-1 py-1.5 text-xs hover:bg-accent'
export function QuickLighting() {
  const t = useText()
  const ids = useViewer((s) => s.selection.selectedIds)
  const id = ids.length === 1 ? ids[0] : undefined
  const selected = useScene((s) => (id ? s.nodes[id as AnyNodeId] : undefined))
  const readOnly = useScene((s) => s.readOnly)
  const kind = mountKind(selected)
  const candidate: unknown = selected
  const light: StringLightNode | null = isStringLight(candidate) ? candidate : null
  const [head, setHead] = useState<BulbHead>('s14')
  const draft = useLightDraft()
  const drawing = useEditor((s) => s.tool === LIGHT_KIND)
  const run = (action: () => void) => {
    try {
      if (readOnly) return
      useLightDraft.setState({ error: '' })
      action()
    } catch (e) {
      useLightDraft.setState({ error: e instanceof Error ? e.message : String(e) })
    }
  }
  const start = (mode: QuickMode) =>
    run(() => {
      // Set the mode before mounting the drawing tool. Never inherit old model filters or closed paths.
      useLightDraft.setState({ settings: quickRope(mode, head) })
      beginLightDrawing(undefined, mode)
    })
  const apply = (straight = false) =>
    run(() => {
      if (!id) return
      const installed = installOnHost(id, straight)
      useViewer.getState().setSelection({ selectedIds: [installed.id as AnyNodeId] })
    })
  const changeFence = (straight: boolean) =>
    run(() => {
      if (light?.surfaceTargets[0]) installOnHost(light.surfaceTargets[0], straight)
    })
  if (drawing && !draft.quick) return null
  return (
    <fieldset disabled={readOnly} className="min-w-0 border-0 p-0 text-xs disabled:opacity-50">
      {drawing ? (
        <>
          <p role="status" data-testid="quick-light-step">
            {draft.points.length
              ? t('再点终点即完成', 'Click the second point to finish')
              : draft.quick === 'auto'
                ? t(
                    '点柱、门窗、栅栏或灌木。其他位置点两下拉线。',
                    'Click a post, opening, fence or shrub. Elsewhere pick two points.',
                  )
                : t('点击起点，再点终点。按 Esc 取消。', 'Pick two points. Esc cancels.')}
          </p>
          <div style={row}>
            <button
              className={button}
              type="button"
              onClick={() => (draft.finish ?? finishLightDrawing)()}
            >
              {t('取消布灯', 'Cancel')}
            </button>
          </div>
        </>
      ) : (
        <>
          {kind && (
            <div style={row}>
              <button className={button} type="button" onClick={() => apply()}>
                {t(
                  kind === 'fence' ? '沿栅栏垂挂' : '一键' + mountLabels[kind],
                  kind === 'fence' ? 'Drape on fence' : 'Light ' + kind,
                )}
              </button>
              {kind === 'fence' && (
                <button className={button} type="button" onClick={() => apply(true)}>
                  {t('沿栅栏拉直', 'Straight on fence')}
                </button>
              )}
            </div>
          )}
          {light && (
            <div style={{ ...row, alignItems: 'center' }}>
              <span>{t('已选灯串', 'Selected')}</span>
              <select
                className={button}
                aria-label={t('所选灯串外观', 'Selected bulb')}
                value={light.asset ? 'custom' : bulbHead(light)}
                onChange={(e) => {
                  const style = e.target.value as BulbHead
                  run(() => updateLight(light.id, bulbLook(style, light.orientation === 'up')))
                }}
              >
                {light.asset && (
                  <option value="custom" disabled>
                    {light.asset.name}
                  </option>
                )}
                {Object.entries(bulbStyles).map(([k, v]) => (
                  <option value={k} key={k}>
                    {t(v, k)}
                  </option>
                ))}
              </select>
              {light.quickMount === 'fence' && (
                <>
                  <button type="button" className={button} onClick={() => changeFence(false)}>
                    {t('垂挂', 'Drape')}
                  </button>
                  <button type="button" className={button} onClick={() => changeFence(true)}>
                    {t('拉直', 'Straight')}
                  </button>
                </>
              )}
            </div>
          )}
          <div style={row}>
            <button className={button} type="button" onClick={() => start('auto')}>
              {t('点物布灯', 'Auto fit')}
            </button>
            <button className={button} type="button" onClick={() => start('sag')}>
              {t('两点垂挂', 'Drape')}
            </button>
            <button className={button} type="button" onClick={() => start('straight')}>
              {t('两点拉直', 'Straight')}
            </button>
          </div>
          <div style={{ ...row, alignItems: 'center' }}>
            <span>{t('新拉线', 'New string')}</span>
            <select
              className={button}
              aria-label={t('新拉线灯泡', 'New bulbs')}
              value={head}
              onChange={(e) => setHead(e.target.value as BulbHead)}
            >
              {Object.entries(bulbStyles).map(([k, v]) => (
                <option value={k} key={k}>
                  {t(v, k)}
                </option>
              ))}
            </select>
          </div>
        </>
      )}
    </fieldset>
  )
}

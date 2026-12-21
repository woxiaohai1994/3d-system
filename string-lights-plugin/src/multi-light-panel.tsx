'use client'
import { useLiveNodeOverrides, useScene } from '@pascal-app/core'
import { Link2, Unlink2 } from 'lucide-react'
import { type ReactNode, useState, useRef, useEffect, useCallback } from 'react'
import { changeLayouts } from './commands'
import { useText, LightReach } from './controls'
import { LayerActions, chip, useActiveGroup } from './layer-actions'
import { batchLighting, editGroup, follows, locked, type Channel, type Layer } from './light-layers'
import { LightPalette } from './light-colors'
import { StrandTabs, useStrandTab } from './strand-tabs'
import { canReshape, liftLine, lineHeight } from './placed-edit'
import { VerticalSlider } from './vertical-slider'
import { currentSupportPath } from './support-edit'
import { isStringLight } from './schema'
import { FormPicker } from './line-form-controls'
import { formAllowed, lineRange, maxRepeats, type LineForm } from './line-form'
import { batchShape, shapeOf, type ShapeChange } from './batch-shape'
import { LightSlider } from './light-slider'
import { effectPresets } from './presets'
import { ProductGrid } from './products'
import type { LightSettings, StringLightNode as Light } from './schema'

export default function MultiLightPanel({ nodes }: { nodes: Light[] }) {
  return <BatchPanel key={nodes.map((l) => l.id).join()} nodes={nodes} />
}
function BatchPanel({ nodes }: { nodes: Light[] }) {
  const t = useText(),
    g = useActiveGroup(nodes),
    readOnly = useScene((s) => s.readOnly)
  const [error, setError] = useState('')
  const rows = nodes.filter((l) => !locked(l))
  const links = g?.links
  const previewed = useRef(new Set<string>())
  const clear = useCallback(() => {
    if (!previewed.current.size) return
    const overrides = new Map(useLiveNodeOverrides.getState().overrides)
    for (const id of previewed.current) overrides.delete(id)
    previewed.current.clear()
    useLiveNodeOverrides.setState({ overrides })
  }, [])
  useEffect(() => clear, [clear])
  const run = (fn: () => void) => {
    try {
      fn()
      setError('')
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      clear()
    }
  }
  const apply = (key: Channel, patch: Partial<LightSettings>) =>
    run(() => (g ? editGroup(g.id, key, patch) : batchLighting(rows, patch)))
  const preview = (key: Channel, patch: Partial<LightSettings>) => {
    const entries = rows
      .filter((l) => !links?.[key] || follows(l, key))
      .map((l) => [l.id, patch] as const)
    previewed.current = new Set(entries.map(([id]) => id))
    useLiveNodeOverrides.getState().setMany(entries)
  }
  function title(k: Channel, label: string, isMixed: boolean) {
    const linked = !!links?.[k],
      Icon = linked ? Link2 : Unlink2
    const n = linked ? rows.filter((l) => !follows(l, k)).length : 0
    return (
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="mr-auto font-medium">
          {label}
          {!linked && isMixed && (
            <span className="pl-1 text-muted-foreground">{t('混合', 'Mixed')}</span>
          )}
        </span>
        {n > 0 && g && (
          <button
            type="button"
            className="text-violet-500"
            title={t('全部跟随', 'Sync all')}
            onClick={() => run(() => editGroup(g.id, k, {}, true))}
          >
            {n} {t('串独立 · 同步', 'solo · sync')}
          </button>
        )}
        {g && (
          <button
            type="button"
            className={chip}
            aria-pressed={linked}
            title={linked ? t('取消统一，恢复各串原值', 'Restore previous values') : undefined}
            onClick={() => run(() => editGroup(g.id, k, linked ? null : {}))}
          >
            <Icon size={13} />
            {t('统一', 'Sync ')}
            {label}
          </button>
        )}
      </div>
    )
  }
  const showLayout = (targets: Light[], patch: (l: Light) => Partial<LightSettings>) => {
    previewed.current = new Set(targets.map((l) => l.id))
    useLiveNodeOverrides.getState().setMany(targets.map((l) => [l.id, patch(l)] as const))
  }
  return (
    <fieldset
      className="min-w-0 space-y-3 border-0 p-3 text-xs"
      disabled={readOnly}
      data-light-batch=""
    >
      <StrandTabs />
      <details open={!!g || undefined}>
        <summary className="cursor-pointer py-1 text-xs text-muted-foreground">
          {t('图层与编组', 'Layers & groups')}
        </summary>
        <LayerActions rows={nodes} />
      </details>
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}

      <BatchControls
        rows={rows}
        links={links}
        title={title}
        apply={apply}
        preview={preview}
        daylight={(followSun) => run(() => batchLighting(rows, { followSun }))}
        layout={(accept, patch, live) => {
          const targets = rows.filter(accept)
          if (live) showLayout(targets, patch)
          else run(() => changeLayouts(targets, patch))
        }}
      />
    </fieldset>
  )
}

type SetChannel = (key: Channel, patch: Partial<LightSettings>) => void
const canShape = (l: LightSettings) => formAllowed(l) && !l.missingSupports?.length
const canSpace = (l: LightSettings) =>
  l.mode !== 'scatter' && !l.foliage && !l.mountsAtPoints && !l.winding

export function BatchControls({
  rows,
  levelId,
  links,
  title: groupTitle,
  apply,
  preview,
  layout,
  daylight,
}: {
  rows: LightSettings[]
  levelId?: string
  links?: Layer['links']
  title?: (key: Channel, label: string, mixed: boolean) => ReactNode
  apply: SetChannel
  preview: SetChannel
  layout: (
    accept: (l: LightSettings) => boolean,
    patch: (l: LightSettings) => Partial<LightSettings>,
    live?: boolean,
  ) => void
  daylight: (followSun: boolean) => void
}) {
  const t = useText(),
    first = rows[0]
  const tab = useStrandTab()
  if (!first) return null
  const title =
    groupTitle ??
    ((_: Channel, label: string, isMixed: boolean) => (
      <strong>
        {label}
        {isMixed && t(' · 混合', ' · Mixed')}
      </strong>
    ))
  const mixed = (key: keyof LightSettings) =>
    rows.some((l) => JSON.stringify(l[key]) !== JSON.stringify(first?.[key]))
  const mixedColor = !links?.color && (mixed('colors') || mixed('colorRule'))
  const effect = links?.effect?.effect ?? (!mixed('effect') ? first?.effect : undefined)
  const brightness = links?.brightness?.brightness ?? first?.brightness ?? 1
  if (tab === 'install') {
    const moving = rows.filter(canReshape)
    const anchor = moving[0]
    if (!anchor)
      return (
        <p className="text-muted-foreground">
          {t('请单选灯串调整安装位置。', 'Select one strand to adjust its placement.')}
        </p>
      )
    const height = lineHeight(isStringLight(anchor) ? currentSupportPath(anchor) : anchor)
    return (
      <div className="space-y-2">
        {moving.length !== rows.length && (
          <div>
            {t('适用 ', 'Applies to ')}
            {moving.length} / {rows.length}
          </div>
        )}
        <VerticalSlider
          relative
          height={height}
          move={(dy, live) => layout(canReshape, (n) => liftLine(n, dy, levelId), live)}
        />
        <p className="text-muted-foreground">
          {t('同步升降，保留各串高低差。', 'Moves together and keeps height differences.')}
        </p>
      </div>
    )
  }
  const paths = rows.filter(canShape)
  const spaced = rows.filter(canSpace)
  const spacing = spaced[0]?.spacing
  const mixedSpacing = spaced.some(
    (l) => l.spacing !== spacing || l.distribution !== spaced[0]?.distribution,
  )
  return (
    <>
      {tab === 'shape' &&
        (!paths.length ? (
          <p className="text-muted-foreground">
            {t('选中的灯串不适用路径造型。', 'These lights do not support path profiles.')}
          </p>
        ) : (
          <BatchForms
            rows={paths}
            total={rows.length}
            apply={(change) => layout(canShape, (l) => batchShape(l, change))}
            preview={(change) => layout(canShape, (l) => batchShape(l, change), true)}
          />
        ))}
      {tab === 'product' && (
        <>
          <ProductGrid rows={rows} changeEach={(derive) => layout(() => true, derive)} />
          {spacing !== undefined && (
            <LightSlider
              label={
                t('灯距', 'Spacing') +
                (mixedSpacing ? t(' · 混合', ' · Mixed') : '') +
                (spaced.length !== rows.length
                  ? ' (' + spaced.length + '/' + rows.length + ')'
                  : '')
              }
              min={2}
              max={Math.max(100, ...spaced.map((l) => l.spacing * 100))}
              step={1}
              precision={0}
              unit="cm"
              mixed={mixedSpacing}
              value={spacing * 100}
              onChange={(v) =>
                layout(canSpace, () => ({ spacing: v / 100, distribution: 'spacing' }), true)
              }
              onCommit={(v) =>
                layout(canSpace, () => ({ spacing: v / 100, distribution: 'spacing' }))
              }
            />
          )}
        </>
      )}
      {tab === 'light' && (
        <>
          <LightPalette
            value={{ ...first, ...links?.color }}
            mixed={mixedColor}
            header={title('color', t('配色', 'Color'), mixedColor)}
            change={({ savedColor, savedPalette, ...p }) =>
              apply(
                'color',
                links || mixedColor
                  ? p
                  : {
                      ...p,
                      ...(savedColor && { savedColor }),
                      ...(savedPalette && { savedPalette }),
                    },
              )
            }
            preview={(p) => preview('color', p)}
          />
          {links && title('brightness', t('亮度', 'Brightness'), mixed('brightness'))}
          <LightSlider
            hideLabel={!!links}
            mixed={!links?.brightness && mixed('brightness')}
            label={
              !links && mixed('brightness')
                ? t('亮度 · 混合', 'Mixed brightness')
                : t('亮度', 'Brightness')
            }
            min={0}
            max={Math.max(100, brightness * 20)}
            unit="%"
            precision={0}
            step={1}
            value={brightness * 20}
            onChange={(v) => preview('brightness', { brightness: v / 20 })}
            onCommit={(v) => apply('brightness', { brightness: v / 20 })}
          />
          <LightReach
            values={rows}
            onChange={(patch) =>
              layout(
                () => true,
                () => patch,
              )
            }
            preview={(patch) =>
              layout(
                () => true,
                () => patch,
                true,
              )
            }
          />
          {title('effect', t('灯效', 'Effect'), mixed('effect') || mixed('effectSpeed'))}
          <div className="grid grid-cols-4 gap-1">
            {effectPresets.map((p) => (
              <button
                key={p.id}
                className={chip + ' !px-0.5 break-words'}
                type="button"
                aria-pressed={effect === p.patch.effect}
                onClick={() =>
                  apply('effect', {
                    effect: p.patch.effect,
                    effectSpeed: p.patch.effectSpeed,
                    blinkShare: 1,
                    playbackRate: 1,
                  })
                }
              >
                {t(p.zh, p.en)}
              </button>
            ))}
          </div>
          {effect && effect !== 'steady' && (
            <>
              <LightSlider
                label={t('速度', 'Speed')}
                min={0.1}
                max={10}
                step={0.1}
                precision={1}
                unit="×"
                value={links?.effect?.effectSpeed ?? first.effectSpeed}
                onChange={(v) => preview('effect', { effectSpeed: v })}
                onCommit={(v) => apply('effect', { effectSpeed: v })}
              />
              <LightSlider
                label={t('闪动占比', 'Share')}
                min={0}
                max={100}
                step={1}
                precision={0}
                unit="%"
                value={(links?.effect?.blinkShare ?? first.blinkShare ?? 1) * 100}
                onChange={(v) => preview('effect', { blinkShare: v / 100 })}
                onCommit={(v) => apply('effect', { blinkShare: v / 100 })}
              />
            </>
          )}
          <button
            type="button"
            className={chip}
            aria-pressed={rows.every((l) => l.followSun !== false)}
            onClick={() => daylight(!rows.every((l) => l.followSun !== false))}
          >
            {t('随昼夜开关', 'Follow daylight')}
          </button>
        </>
      )}
    </>
  )
}

function BatchForms({
  rows,
  total,
  apply,
  preview,
}: {
  rows: LightSettings[]
  total: number
  apply: (change: ShapeChange) => void
  preview: (change: ShapeChange) => void
}) {
  const t = useText()
  const forms = rows.map(shapeOf)
  const first = forms[0]!
  const kind = forms.every((f) => f.kind === first.kind && (!f.knots || f.kind === 'custom'))
    ? first.kind
    : undefined
  const wave = kind === 'wave'
  const repeated = wave || kind === 'swag' || kind === 'zigzag'
  const mixed = (key: keyof LineForm) =>
    forms.some((f) => f[key] !== first[key]) ? t(' · 混合', ' · Mixed') : ''
  const adjustable = kind && kind !== 'straight' && kind !== 'custom'
  const limit = repeated
    ? Math.min(...rows.map((l, i) => maxRepeats(kind, lineRange(l, forms[i]!).sites)))
    : 1
  return (
    <div data-batch-form="" className="space-y-2">
      <div className="flex items-center justify-between">
        <strong>
          {t('造型', 'Shape')}
          {!kind && t(' · 混合', ' · Mixed')}
          {kind === 'custom' && t(' · 自定义', ' · Custom')}
        </strong>
        {rows.length !== total && (
          <span className="text-muted-foreground">
            {t('适用 ', 'Applies to ')}
            {rows.length} / {total}
          </span>
        )}
      </div>
      <FormPicker
        chip={chip}
        kind={kind}
        onPick={(key) => {
          if (key !== kind) apply({ kind: key })
        }}
      />
      {kind === 'custom' && (
        <p className="text-muted-foreground">
          {t('单选一条灯串，调整它的控制点。', 'Select a strand to fine-tune its control points.')}
        </p>
      )}
      {adjustable && limit > 1 && (
        <LightSlider
          label={(wave ? t('波数', 'Waves') : t('跨数', 'Spans')) + mixed('count')}
          min={1}
          max={limit}
          step={1}
          precision={0}
          mixed={!!mixed('count')}
          value={Math.min(limit, first.count)}
          onChange={(count) => preview({ count })}
          onCommit={(count) => apply({ count })}
        />
      )}
      {adjustable && (
        <LightSlider
          label={(wave ? t('振幅', 'Amplitude') : t('下垂深度', 'Depth')) + mixed('depth')}
          min={1}
          max={Math.max(100, Math.ceil(first.depth * 100))}
          step={1}
          precision={0}
          unit="cm"
          mixed={!!mixed('depth')}
          value={first.depth * 100}
          onChange={(v) => preview({ depth: v / 100 })}
          onCommit={(v) => apply({ depth: v / 100 })}
        />
      )}
    </div>
  )
}

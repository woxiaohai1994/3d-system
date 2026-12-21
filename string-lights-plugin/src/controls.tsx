'use client'

import { PanelSection, SegmentedControl, SliderControl, ToggleControl } from '@pascal-app/editor'
import { useI18n } from '@pascal-app/editor/i18n'
import { useMemo } from 'react'

import { retryLampModel, useLightAssets } from './assets'
import { LightSlider } from './light-slider'
import { bulbReach, reachScale } from './photometry'
import { ColorPresetPicker, EffectPresetPicker } from './preset-picker'
import { type LightSettings, parseLightSettings, type Vec3 } from './schema'

const rowClass = 'flex items-center justify-between gap-2 text-xs text-muted-foreground'
const inputClass =
  'h-9 min-w-0 rounded-lg border border-border/50 bg-secondary px-2 text-xs text-foreground outline-none focus-visible:ring-1 focus-visible:ring-ring'
export function useText() {
  const { locale } = useI18n()
  return (zh: string, en: string) => (locale === 'zh-CN' ? zh : en)
}
export function Choices({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: string
  options: [string, string][]
  onChange: (v: string) => void
}) {
  return (
    <fieldset className="flex min-w-0 flex-col gap-1.5 border-0 p-0" aria-label={label}>
      <span className="text-xs text-muted-foreground">{label}</span>
      <SegmentedControl
        value={value}
        onChange={onChange}
        options={options.map(([value, label]) => ({ value, label }))}
      />
    </fieldset>
  )
}
export function LightReach({
  values,
  onChange,
  preview = onChange,
}: {
  values: LightSettings[]
  preview?: (patch: Partial<LightSettings>) => void
  onChange: (patch: Partial<LightSettings>) => void
}) {
  const first = values[0]!
  const scale = first.reachScale ?? reachScale.default
  const mixedScale = values.some((v) => (v.reachScale ?? reachScale.default) !== scale)
  const ranges = values.map((v) => bulbReach(v.bulbHead, v.reachScale))
  const min = Math.min(...ranges),
    max = Math.max(...ranges)
  const range = min === max ? min.toFixed(2) : min.toFixed(2) + '–' + max.toFixed(2)

  const t = useText()
  return (
    <>
      <LightSlider
        label={t('照射范围', 'Light reach')}
        min={reachScale.min}
        max={reachScale.max}
        value={scale}
        precision={1}
        step={0.1}
        unit="×"
        mixed={mixedScale}
        onChange={(reachScale) => preview({ reachScale })}
        onCommit={(reachScale) => onChange({ reachScale })}
      />
      <p className="text-xs text-muted-foreground">
        {min === max ? t('最远约 ', 'Up to ') : t('各灯型最远约 ', 'By bulb type, up to ')}
        {range} m
      </p>
    </>
  )
}
export function LightingPresets({
  values,
  onChange,
}: {
  values: LightSettings[]
  onChange: (patch: Partial<LightSettings>) => void
}) {
  const first = values[0]!
  const mixed = (keys: (keyof LightSettings)[]) =>
    values.some((v) => keys.some((k) => JSON.stringify(v[k]) !== JSON.stringify(first[k])))
  return (
    <>
      <ColorPresetPicker
        value={first}
        mixed={mixed(['colors', 'colorRule', 'blockSize'])}
        onChange={onChange}
      />
      <EffectPresetPicker
        value={first}
        mixed={mixed(['brightness', 'effect', 'effectSpeed'])}
        onChange={onChange}
      />
    </>
  )
}
export function LightControls({
  value,
  onChange,
  onPreview = onChange,
  onCommit = onChange,
  editPoints = false,
  section,
}: {
  value: LightSettings
  onChange: (patch: Partial<LightSettings>) => void
  onPreview?: (patch: Partial<LightSettings>) => void
  onCommit?: (patch: Partial<LightSettings>) => void
  editPoints?: boolean
  section: import('./strand-tabs').StrandTab
}) {
  const s = useMemo(() => parseLightSettings(value), [value])
  const t = useText()
  const assetError = useLightAssets((state) => (s.asset ? state.errors[s.asset.src] : false))
  const loadedMaterials = useLightAssets((state) =>
    s.asset ? state.materials[s.asset.src] : undefined,
  )

  const number = (
    key: keyof LightSettings,
    label: string,
    min: number,
    max: number,
    step = 0.01,
    unit = '',
  ) => (
    <SliderControl
      key={key}
      label={label}
      value={s[key] as number}
      min={min}
      max={max}
      step={step}
      precision={step >= 1 ? 0 : step < 0.001 ? 4 : 3}
      unit={unit}
      restoreOnCommit={false}
      onChange={(v) => onPreview({ [key]: v })}
      onCommit={(v) => onCommit({ [key]: v })}
    />
  )
  const choose = (key: keyof LightSettings, label: string, options: [string, string][]) => (
    <Choices
      label={label}
      value={String(s[key])}
      options={options}
      onChange={(v) =>
        onChange({ [key]: v, ...(key === 'curve' ? { spanKinds: [], lineForm: undefined } : {}) })
      }
    />
  )
  const check = (key: keyof LightSettings, label: string) => (
    <ToggleControl label={label} checked={!!s[key]} onChange={(v) => onChange({ [key]: v })} />
  )
  const vector = (key: 'region' | 'position' | 'rotation', label: string) => (
    <div>
      {s[key].map((v, i) => (
        <SliderControl
          key={['X', 'Y', 'Z'][i]}
          label={`${label} ${['X', 'Y', 'Z'][i]}`}
          value={v}
          min={key === 'region' ? 0.02 : -1000}
          max={key === 'region' ? 100 : 1000}
          step={0.05}
          precision={2}
          unit={key === 'rotation' ? '' : 'm'}
          restoreOnCommit={false}
          onChange={(v) => {
            const next = [...s[key]] as Vec3
            next[i] = v
            onPreview({ [key]: next })
          }}
          onCommit={(v) => {
            const next = [...s[key]] as Vec3
            next[i] = v
            onCommit({ [key]: next })
          }}
        />
      ))}
    </div>
  )
  return (
    <div data-string-light-controls className="pb-3 text-foreground">
      {!s.foliage && (
        <>
          {section === 'install' && (
            <PanelSection title={t('布置方式', 'Layout')}>
              {!s.lightZone && (
                <Choices
                  label={t('模式', 'Mode')}
                  value={s.mode}
                  options={[
                    ['path', t('沿路径', 'Path')],
                    ['wrap', t('缠绕', 'Wrap')],
                    ['scatter', t('空间散点', 'Scatter')],
                  ]}
                  onChange={(mode) =>
                    onChange({
                      mode: mode as LightSettings['mode'],
                      distribution: mode === 'scatter' ? 'density' : 'spacing',
                      cableVisible: mode !== 'scatter',
                    })
                  }
                />
              )}
              {s.mode === 'path' && (
                <>
                  {choose('curve', t('线形', 'Curve'), [
                    ['sag', t('自然下垂', 'Sag')],
                    ['straight', t('拉直', 'Straight')],
                    ['bezier', t('贝塞尔', 'Bézier')],
                  ])}
                  {(!editPoints || s.winding || s.canopy || s.points.length < 3) &&
                    check('closed', t('闭合路径', 'Closed path'))}
                </>
              )}
              {s.mode === 'wrap' && (
                <>
                  {number('radius', t('底部半径', 'Bottom radius'), 0.02, 50, 0.05, 'm')}
                  {number('topRadius', t('顶部半径', 'Top radius'), 0.02, 50, 0.05, 'm')}
                  {number('height', t('缠绕高度', 'Height'), 0.02, 100, 0.1, 'm')}
                  {number(
                    'phase',
                    t('起始角度（弧度）', 'Start angle (rad)'),
                    -Math.PI,
                    Math.PI,
                    0.1,
                  )}
                </>
              )}
              {s.mode === 'scatter' && (
                <>
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    {t('仅布置灯泡，不生成电线。', 'Bulbs only; no cable.')}
                  </p>
                  {choose('regionShape', t('区域', 'Region'), [
                    ['ellipsoid', t('椭球', 'Ellipsoid')],
                    ['box', t('长方体', 'Box')],
                  ])}
                  {vector('region', t('尺寸', 'Size'))}
                  {number('depth', t('向内分布深度', 'Shell depth'), 0.01, 1, 0.05)}
                  {number('minDistance', t('灯泡最小间隔', 'Minimum distance'), 0, 5, 0.01, 'm')}
                </>
              )}
              {editPoints && vector('position', t('位置', 'Position'))}
              {editPoints && (
                <SliderControl
                  label={t('旋转', 'Rotation')}
                  value={(s.rotation[1] * 180) / Math.PI}
                  min={-180}
                  max={180}
                  step={1}
                  precision={1}
                  unit="°"
                  restoreOnCommit={false}
                  onChange={(v) =>
                    onPreview({ rotation: [s.rotation[0], (v * Math.PI) / 180, s.rotation[2]] })
                  }
                  onCommit={(v) =>
                    onCommit({ rotation: [s.rotation[0], (v * Math.PI) / 180, s.rotation[2]] })
                  }
                />
              )}
            </PanelSection>
          )}
          {section === 'product' && s.asset && (
            <PanelSection title={t('外部模型校准', 'Calibrate model')} defaultExpanded={false}>
              {s.asset && assetError && (
                <p role="alert" className="text-xs text-amber-400">
                  {t(
                    '模型加载失败，当前显示占位灯泡。请检查模型是否仍在模型库中。',
                    'Model failed to load. Placeholder bulbs are shown; check the asset library.',
                  )}
                  <button
                    type="button"
                    className="ml-2 underline underline-offset-4"
                    onClick={() => retryLampModel(s.asset!.src)}
                  >
                    {t('重新加载', 'Retry')}
                  </button>
                </p>
              )}
              {s.asset ? (
                <>
                  {number('modelScale', t('模型倍率', 'Model scale'), 0.001, 100, 0.01)}
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    {t(
                      '保留模型中的灯座、夹子和地插。下方仅标记灯泡发光部分。',
                      'Socket, clip and stake stay intact. Mark only luminous parts below.',
                    )}
                  </p>
                  <label className={rowClass}>
                    {t('发光材质/网格名称', 'Emission material/mesh names')}
                    <input
                      aria-label={t('发光材质/网格名称', 'Emission material/mesh names')}
                      className={`${inputClass} w-36`}
                      key={s.asset.id + s.asset.emissionMaterials.join(',')}
                      defaultValue={s.asset.emissionMaterials.join(',')}
                      onBlur={(e) =>
                        onChange({
                          asset: {
                            ...s.asset!,
                            emissionMaterials: e.target.value
                              .split(',')
                              .map((v) => v.trim())
                              .filter(Boolean),
                          },
                        })
                      }
                    />
                  </label>
                  {s.asset.connection.map((v, i) => (
                    <SliderControl
                      key={['X', 'Y', 'Z'][i]}
                      label={`${t('接线点', 'Connection')} ${['X', 'Y', 'Z'][i]}`}
                      value={v}
                      precision={3}
                      step={0.01}
                      restoreOnCommit={false}
                      onCommit={(v) => {
                        const connection = [...s.asset!.connection] as Vec3
                        connection[i] = v
                        onCommit({ asset: { ...s.asset!, connection } })
                      }}
                      onChange={(v) => {
                        const connection = [...s.asset!.connection] as Vec3
                        connection[i] = v
                        onPreview({ asset: { ...s.asset!, connection } })
                      }}
                    />
                  ))}
                </>
              ) : null}
              {s.asset && (
                <>
                  <div className="flex flex-wrap gap-1.5">
                    {[...new Set([...s.asset.availableMaterials, ...(loadedMaterials ?? [])])].map(
                      (name) => (
                        <button
                          type="button"
                          key={name}
                          className="rounded-md border border-border/50 bg-secondary px-2 py-1 text-xs text-muted-foreground transition-colors hover:text-foreground aria-pressed:bg-accent aria-pressed:text-foreground aria-pressed:ring-1 aria-pressed:ring-ring"
                          aria-pressed={s.asset!.emissionMaterials.includes(name)}
                          onClick={() =>
                            onChange({
                              asset: {
                                ...s.asset!,
                                emissionMaterials: s.asset!.emissionMaterials.includes(name)
                                  ? s.asset!.emissionMaterials.filter((v) => v !== name)
                                  : [...s.asset!.emissionMaterials, name],
                              },
                            })
                          }
                        >
                          {name}
                        </button>
                      ),
                    )}
                  </div>
                  {s.asset.rotation.map((v, i) => (
                    <SliderControl
                      key={['X', 'Y', 'Z'][i]}
                      label={`${t('模型校准旋转', 'Model rotation')} ${['X', 'Y', 'Z'][i]}`}
                      value={(v * 180) / Math.PI}
                      min={-180}
                      max={180}
                      step={1}
                      precision={1}
                      unit="°"
                      restoreOnCommit={false}
                      onCommit={(v) => {
                        const rotation = [...s.asset!.rotation] as Vec3
                        rotation[i] = (v * Math.PI) / 180
                        onCommit({ asset: { ...s.asset!, rotation } })
                      }}
                      onChange={(v) => {
                        const rotation = [...s.asset!.rotation] as Vec3
                        rotation[i] = (v * Math.PI) / 180
                        onPreview({ asset: { ...s.asset!, rotation } })
                      }}
                    />
                  ))}
                </>
              )}
            </PanelSection>
          )}
        </>
      )}
      {section === 'light' && (
        <div className="space-y-3 px-3">
          <LightingPresets values={[s]} onChange={onChange} />
        </div>
      )}
      {section === 'product' &&
        s.mode !== 'scatter' &&
        !s.foliage &&
        check('cableVisible', t('显示电线', 'Show cable'))}
    </div>
  )
}

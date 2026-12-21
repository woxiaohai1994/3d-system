'use client'
import { LightSlider } from './light-slider'
import { Check, Plus, X, ArrowLeft, ArrowRight } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { LightReach, useText } from './controls'
import { ChoiceMenu, Choice } from '@pascal-app/editor/ui/dropdown-menu'
import { effectPresets, quickPalettes } from './presets'
import type { LightSettings } from './schema'

export const chips = ['#ffe2a0', '#ffffff', '#ff4e4e', '#5bed91', '#56baff', '#9172ff', '#fb81c3']
type Patch = (p: Partial<LightSettings>) => void
export function LightPalette({
  value: s,
  change,
  preview = change,
  mixed = false,
  header,
  extra,
}: {
  value: LightSettings
  change: Patch
  preview?: Patch
  mixed?: boolean
  header?: ReactNode
  extra?: ReactNode
}) {
  const t = useText()
  const [index, focus] = useState(0)
  const multi = s.colors.length > 1 && s.colorRule !== 'uniform'
  const selected = multi ? Math.min(s.colors.length - 1, index) : 0
  const choose = (colors: string[], reset = false) => {
    const saved = multi
      ? { savedPalette: s.colors }
      : { savedColor: s.colors[0], ...(s.colors.length > 1 && { savedPalette: s.colors }) }
    change({
      ...saved,
      colors,
      colorRule:
        colors.length === 1
          ? 'uniform'
          : reset || s.colorRule === 'uniform'
            ? 'sequence'
            : s.colorRule,
    })
  }
  function shift(d: number) {
    const colors = s.colors.slice()
    colors.splice(selected + d, 0, ...colors.splice(selected, 1))
    focus(selected + d)
    choose(colors)
  }

  return (
    <>
      <div className="flex items-center justify-between">
        {header ?? <span className="font-medium">{t('配色', 'Color')}</span>}
        <div className="flex rounded-lg bg-secondary p-0.5">
          {[false, true].map((v) => (
            <button
              key={String(v)}
              type="button"
              aria-pressed={!mixed && v === multi}
              className="rounded-md px-3 py-1.5 text-muted-foreground hover:text-foreground aria-pressed:bg-violet-500/20 aria-pressed:text-violet-700 dark:aria-pressed:text-violet-200"
              onClick={() => {
                if (mixed || multi !== v) {
                  focus(0)
                  choose(
                    v
                      ? s.colors.length > 1
                        ? s.colors
                        : (s.savedPalette ?? quickPalettes[0]!.patch.colors.slice())
                      : [s.savedColor ?? chips[0]!],
                  )
                }
              }}
            >
              {v ? t('多色', 'Multicolor') : t('单色', 'Single')}
            </button>
          ))}
        </div>

        {extra}
      </div>
      {!mixed && multi && (
        <>
          <div className="grid grid-cols-3 gap-1.5">
            {quickPalettes.map(({ id, zh, en, patch }) => (
              <button
                type="button"
                key={id}
                title={t(zh, en)}
                aria-label={t(zh, en)}
                aria-pressed={patch.colors.join() === s.colors.join()}
                className="flex min-h-9 items-center justify-center gap-1 rounded-lg bg-secondary px-1 hover:bg-accent aria-pressed:ring-1 aria-pressed:ring-violet-400"
                onClick={() => {
                  choose(patch.colors.slice(), true)
                  focus(0)
                }}
              >
                {patch.colors.map((c) => (
                  <span key={c} className="h-4 w-3.5 rounded-sm" style={{ background: c }} />
                ))}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {Array.from(s.colors.entries(), ([i, c]) => (
              <button
                type="button"
                key={i}
                aria-label={t('编辑颜色 ', 'Edit color ') + (i + 1)}
                aria-pressed={i === selected}
                className="size-6 rounded-md border border-black/10 aria-pressed:ring-2 aria-pressed:ring-violet-400 aria-pressed:ring-offset-1 aria-pressed:ring-offset-background"
                style={{ background: c }}
                onClick={() => focus(i)}
              />
            ))}
            {s.colors.length < 12 && (
              <button
                type="button"
                className="rounded-md bg-secondary p-1.5 hover:bg-accent"
                aria-label={t('加颜色', 'Add color')}
                onClick={() => {
                  focus(s.colors.length)
                  choose([...s.colors, chips[s.colors.length % chips.length]!])
                }}
              >
                <Plus size={14} />
              </button>
            )}
            <div className="ml-auto flex">
              {([-1, 1, 0] as const).map((d, i) => {
                const Icon = [ArrowLeft, ArrowRight, X][i]!
                return (
                  <button
                    key={d}
                    type="button"
                    aria-label={t(
                      ['左移', '右移', '删除颜色'][i]!,
                      ['Left', 'Right', 'Remove color'][i]!,
                    )}
                    disabled={selected + d < 0 || selected + d >= s.colors.length}
                    className="rounded-md p-1.5 hover:bg-accent disabled:opacity-30"
                    onClick={() =>
                      d ? shift(d) : choose(s.colors.filter((_, j) => j !== selected))
                    }
                  >
                    <Icon size={14} />
                  </button>
                )
              })}
            </div>
          </div>
        </>
      )}
      <div className="flex justify-between gap-1.5">
        {chips.map((color, i) => (
          <button
            key={color}
            type="button"
            aria-label={t(
              ['暖白', '白色', '红色', '绿色', '蓝色', '紫色', '粉色'][i]!,
              ['Warm', 'White', 'Red', 'Green', 'Blue', 'Purple', 'Pink'][i]!,
            )}
            className="grid size-7 place-items-center rounded-lg border border-black/10 text-black/70 hover:scale-105"
            aria-pressed={!mixed && color === s.colors[selected]}
            style={{ background: color }}
            onClick={() =>
              choose(
                mixed || !multi ? [color] : s.colors.map((c, i) => (i === selected ? color : c)),
              )
            }
          >
            {!mixed && color === s.colors[selected] && <Check size={15} />}
          </button>
        ))}
        <label
          className="relative size-7 overflow-hidden rounded-full"
          style={{ background: 'conic-gradient(#ff7677,#ffe37b,#5de2a3,#6eb6ff,#c290ff,#ff7677)' }}
        >
          <input
            aria-label={t('自定灯色', 'Custom color')}
            type="color"
            className="absolute inset-0 size-full cursor-pointer opacity-0"
            value={s.colors[selected]}
            onChange={(e) =>
              choose(
                mixed || !multi
                  ? [e.target.value]
                  : s.colors.map((c, i) => (i === selected ? e.target.value : c)),
              )
            }
          />
        </label>
      </div>
      {!mixed && multi && (
        <div className="flex items-center justify-between gap-3">
          <span>{t('排列', 'Order')}</span>
          <ChoiceMenu
            aria-label={t('颜色排列', 'Color order')}
            className="w-2/3"
            value={s.colorRule}
            onPick={(v) => change({ colorRule: v as LightSettings['colorRule'] })}
          >
            <Choice value="sequence">{t('按序交替', 'Sequence')}</Choice>
            <Choice value="blocks">{t('分组', 'Groups')}</Choice>
            <Choice value="gradient">{t('渐变', 'Gradient')}</Choice>
            <Choice value="random">{t('随机', 'Random')}</Choice>
          </ChoiceMenu>
        </div>
      )}
      {!mixed && multi && s.colorRule === 'blocks' && (
        <LightSlider
          label={t('分组跨度', 'Block size')}
          value={s.blockSize}
          min={1}
          max={100}
          precision={0}
          step={1}
          onChange={(blockSize) => preview({ blockSize })}
          onCommit={(blockSize) => change({ blockSize })}
        />
      )}
    </>
  )
}
export function LightColors({
  value: s,
  change,
  preview = change,
}: {
  value: LightSettings
  change: Patch
  preview?: Patch
}) {
  const t = useText()
  function slider(
    key: 'brightness' | 'effectSpeed' | 'blinkShare',
    label: string,
    max: number,
    min: number,
    step: number,
    factor: number,
    unit: string,
  ) {
    const patch = (v: number) => ({ [key]: v / factor })
    return (
      <LightSlider
        label={label}
        value={Number(((s[key] ?? 1) * factor).toFixed(2))}
        step={step}
        precision={step < 1 ? 1 : 0}
        unit={unit}
        min={min}
        max={max}
        onChange={(v) => preview(patch(v))}
        onCommit={(v) => change(patch(v))}
      />
    )
  }
  return (
    <section data-strand-color="" className="space-y-2.5 text-xs">
      <LightPalette
        value={s}
        change={change}
        preview={preview}
        extra={
          <button
            type="button"
            role="switch"
            aria-checked={s.brightness > 0}
            aria-label={t('开灯', 'Light on')}
            className="flex h-5 w-9 items-center rounded-full bg-muted-foreground/40 p-0.5 aria-checked:bg-violet-500"
            onClick={() =>
              change(
                s.brightness
                  ? { savedBrightness: s.brightness, brightness: 0 }
                  : { brightness: s.savedBrightness || 1.5, followSun: false },
              )
            }
          >
            <span
              className={
                'size-4 rounded-full bg-white shadow-sm transition-transform ' +
                (s.brightness ? 'translate-x-4' : '')
              }
            />
          </button>
        }
      />
      {slider(
        'brightness',
        t('亮度', 'Brightness'),
        Math.max(100, s.brightness * 20),
        0,
        1,
        20,
        '%',
      )}
      <LightReach values={[s]} onChange={change} preview={preview} />
      <div className="flex items-center justify-between gap-3">
        <span>{t('灯效', 'Effect')}</span>
        <ChoiceMenu
          aria-label={t('发光模式', 'Effect')}
          className="w-2/3"
          value={s.effect}
          onPick={(v) => change({ effect: v as LightSettings['effect'] })}
        >
          {effectPresets.map(({ id, zh, en, patch }) => (
            <Choice key={id} value={patch.effect}>
              {t(zh, en)}
            </Choice>
          ))}
        </ChoiceMenu>
      </div>
      {s.effect !== 'steady' && (
        <>
          {slider('effectSpeed', t('速度', 'Speed'), 10, 0.1, 0.1, 1, '×')}
          {slider('blinkShare', t('闪动占比', 'Participation'), 100, 0, 1, 100, '%')}
        </>
      )}
      <label className="flex items-center justify-between py-1 text-muted-foreground">
        {t('随昼夜开关', 'Follow daylight')}
        <input
          className="size-4 accent-violet-500"
          type="checkbox"
          checked={s.followSun !== false}
          onChange={(e) => change({ followSun: e.target.checked })}
        />
      </label>
    </section>
  )
}

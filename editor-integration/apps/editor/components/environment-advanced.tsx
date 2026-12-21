'use client'
import { Choice, ChoiceMenu } from '@pascal-app/editor/ui/dropdown-menu'
import { type SiteNode, useLiveNodeOverrides, useScene } from '@pascal-app/core'
import {
  normalizeSceneLook,
  productEffects,
  productPalettes,
  type SceneLook,
  type WindowLight,
} from '@pascal-app/viewer'
import { AdvancedDisclosure, SELECT_CLASS, WeatherChoices } from '@environment/atmosphere/controls'
import { ParameterRange } from '@environment/parameter-range'
import { useI18n } from '@pascal-app/editor/i18n'
import { Camera, Lightbulb, PanelsTopLeft } from 'lucide-react'
import { EnvironmentViews } from './environment-views'
import { useId, useEffect, useMemo, useRef, useState } from 'react'
import { create } from 'zustand'

export const useOptics = create(() => ({ hdr: true }))

const paletteNames = [
  '逐串配色',
  '香槟暖白',
  '缤纷彩色',
  '红蓝黄绿',
  '经典红绿',
  '糖杖红白',
  '红金圣诞',
  '冰蓝雪白',
  '红绿暖白',
]
const effectNames = ['逐串灯效', '常亮', '同步闪', '呼吸', '星闪', '交替', '追逐', '波浪', '往返']
export function EnvironmentAdvanced({ site, readOnly }: { site: SiteNode; readOnly: boolean }) {
  const zh = useI18n().locale === 'zh-CN'
  const heading = useId()
  const look = normalizeSceneLook(site.metadata.sceneLook)
  function update(patch: Partial<SceneLook>) {
    const scene = useScene.getState()
    const target = scene.nodes[site.id]
    if (scene.readOnly || target?.type !== 'site') return
    const current = normalizeSceneLook(target.metadata.sceneLook)
    if (!Object.entries(patch).some(([k, v]) => current[k as keyof SceneLook] !== v)) return
    scene.updateNode(site.id, {
      metadata: { ...target.metadata, sceneLook: { ...current, ...patch } },
    })
  }
  const [selected, select] = useState('')
  const nodes = useScene((s) => s.nodes)
  const openings = useMemo(
    () =>
      Object.values(nodes).filter(
        (n) =>
          n.type === 'window' || (n.type === 'door' && n.segments.some((s) => s.type === 'glass')),
      ),
    [nodes],
  )
  const id = openings.some((n) => n.id === selected) ? selected : ''
  const mode = id
    ? (look.windows[id] ?? look.indoor)
    : Object.keys(look.windows).length
      ? 'mixed'
      : look.indoor
  const hdr = useOptics((s) => s.hdr)
  const palettes = ['original', ...Object.keys(productPalettes)]
  const pending = useRef(false)
  const preview = useLiveNodeOverrides((s) => s.get(site.id)?.sceneLook)
  const values = preview ? normalizeSceneLook(preview) : look
  useEffect(
    () => () => {
      useLiveNodeOverrides.getState().clearFields(site.id, ['sceneLook'])
    },
    [site.id],
  )
  function end(commit: boolean) {
    if (!pending.current) return
    pending.current = false
    const live = useLiveNodeOverrides.getState()
    const next = live.get(site.id)?.sceneLook
    live.clearFields(site.id, ['sceneLook'])
    if (commit && next) update(next as Partial<SceneLook>)
  }
  function range(key: 'brightness' | 'halo' | 'speed' | 'spill', label: string) {
    const speed = key === 'speed'
    const scale = speed ? 1 : 100
    return (
      <ParameterRange
        label={label}
        min={speed ? 0.25 : 0}
        max={2 * scale}
        step={speed ? 0.05 : 1}
        precision={speed ? 2 : 0}
        unit={speed ? '×' : '%'}
        value={values[key] * scale}
        onChange={(n) => {
          const patch = { [key]: n / scale }
          if (pending.current)
            useLiveNodeOverrides.getState().set(site.id, { sceneLook: { ...look, ...patch } })
          else update(patch)
        }}
      />
    )
  }
  return (
    <fieldset
      disabled={readOnly}
      data-brightness-preview=""
      className="flex min-w-0 flex-col gap-2 disabled:opacity-50"
      onPointerDownCapture={(e) => {
        const el = e.target
        if (
          e.isPrimary &&
          e.button === 0 &&
          el instanceof HTMLInputElement &&
          el.type === 'range'
        ) {
          pending.current = true
          el.setPointerCapture(e.pointerId)
        }
      }}
      onPointerUpCapture={(e) => {
        if (pending.current && e.target instanceof HTMLInputElement) e.target.blur()
        end(true)
      }}
      onPointerCancel={() => end(false)}
      onLostPointerCapture={() => end(false)}
    >
      <AdvancedDisclosure
        id={heading + '-lamps'}
        icon={Lightbulb}
        title={zh ? '灯光' : 'Lighting'}
        description={zh ? '灯串、表面受光与光晕' : 'String lights, reflected light and glow'}
      >
        <label className="flex min-h-9 min-w-0 items-center justify-between gap-3 text-xs">
          {zh ? '灯串' : 'String lights'}
          <input
            type="checkbox"
            className="size-4 accent-primary"
            checked={look.products}
            onChange={(e) => update({ products: e.target.checked })}
          />
        </label>
        <div className="grid min-w-0 grid-cols-2 gap-2">
          <ChoiceMenu
            className={SELECT_CLASS}
            aria-label={zh ? '配色' : 'Palette'}
            value={look.palette}
            onPick={(pickedValue) => update({ palette: pickedValue as SceneLook['palette'] })}
          >
            {palettes.map((k, i) => (
              <Choice key={k} value={k}>
                {zh ? paletteNames[i] : k}
              </Choice>
            ))}
          </ChoiceMenu>
          <ChoiceMenu
            className={SELECT_CLASS}
            aria-label={zh ? '灯效' : 'Effect'}
            value={look.effect}
            onPick={(pickedValue) => update({ effect: pickedValue as SceneLook['effect'] })}
          >
            {productEffects.map((k, i) => (
              <Choice key={k} value={k}>
                {zh ? effectNames[i] : k}
              </Choice>
            ))}
          </ChoiceMenu>
        </div>
        {look.effect !== 'original' &&
          look.effect !== 'steady' &&
          range('speed', zh ? '速度' : 'Speed')}
        {range('brightness', zh ? '灯珠亮度' : 'Brightness')}
        {range('spill', zh ? '表面受光' : 'Surface lighting')}
        <WeatherChoices
          label={zh ? '镜头光效' : 'Lens effect'}
          choices={(zh ? ['清晰', '柔光', '辉光'] : ['Clear', 'Soft', 'Bloom']).map(
            (label, value) => ({ label, value, max: value }),
          )}
          value={look.glow}
          onChange={(glow) => update({ glow: glow as SceneLook['glow'] })}
        />
        {look.glow !== 0 && range('halo', zh ? '光晕强度' : 'Halo')}
        {!hdr && look.glow === 2 && (
          <span className="text-xs text-sidebar-foreground/60">
            {zh ? '当前设备使用柔光。' : 'Soft glow on this device.'}
          </span>
        )}
      </AdvancedDisclosure>
      <AdvancedDisclosure
        id={heading + '-openings'}
        icon={PanelsTopLeft}
        title={zh ? '窗灯' : 'Window lights'}
        description={zh ? '按门窗设置室内灯光' : 'Interior lighting by opening'}
      >
        <ChoiceMenu
          aria-label={zh ? '窗灯分区' : 'Window zone'}
          className={SELECT_CLASS}
          value={id}
          onPick={(pickedValue) => select(pickedValue)}
        >
          <Choice value="">
            {zh ? '全部门窗' : 'All openings'}
            {Object.keys(look.windows).length ? (zh ? ' · 分区' : ' · Mixed') : ''}
          </Choice>
          {openings.map((n, i) => (
            <Choice key={n.id} value={n.id}>
              {i + 1} ·{' '}
              {n.name || (n.type === 'door' ? (zh ? '门' : 'Door') : zh ? '窗' : 'Window')} ·{' '}
              {n.id.slice(-4)}
            </Choice>
          ))}
        </ChoiceMenu>

        <ChoiceMenu
          aria-label={zh ? '室内亮灯' : 'Interior'}
          className={SELECT_CLASS}
          value={mode}
          onPick={(pickedValue) => {
            const value = pickedValue as WindowLight
            if (!id) return update({ indoor: value, windows: {} })
            const windows = { ...look.windows, [id]: value }
            if (value === look.indoor) delete windows[id]
            update({ windows })
          }}
        >
          {mode === 'mixed' && (
            <Choice disabled value="mixed">
              {zh ? '分区设置' : 'Mixed'}
            </Choice>
          )}
          <Choice value="auto">{zh ? '随昼夜变化' : 'Automatic'}</Choice>
          <Choice value="off">{zh ? '关闭' : 'Off'}</Choice>
          <Choice value="white">{zh ? '白光' : 'White'}</Choice>
          <Choice value="on">{zh ? '暖光' : 'Warm'}</Choice>
        </ChoiceMenu>
      </AdvancedDisclosure>
      <AdvancedDisclosure
        id={heading + '-views'}
        icon={Camera}
        title={zh ? '机位' : 'Camera views'}
        description={
          zh ? '保存和调用镜头、天气与灯光' : 'Save and recall the camera, weather and lights'
        }
      >
        <EnvironmentViews site={site} zh={zh} />
      </AdvancedDisclosure>
    </fieldset>
  )
}

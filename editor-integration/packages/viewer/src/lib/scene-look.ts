import { useLiveNodeOverrides, useScene } from '@pascal-app/core'
import type { SceneAtmosphereSource } from '../components/viewer/scene-atmosphere'
import useViewer from '../store/use-viewer'

export const productPalettes = {
  warm: ['#ffdb94'],
  multi: ['#ff374f', '#ff9836', '#ffde36', '#20ef8b', '#268aff', '#c64cff'],
  primary: ['#ff2139', '#2474ff', '#ffda1f', '#0add54'],
  classic: ['#ff1d32', '#0fdc51'],
  candy: ['#ff202d', '#fff7ed'],
  gold: ['#ff1929', '#ffac23'],
  ice: ['#3385ff', '#83deff', '#f5fcff'],
  festive: ['#ff2435', '#0be050', '#ffde9d'],
}
export const productEffects = [
  'original',
  'steady',
  'blink',
  'breath',
  'twinkle',
  'alternate',
  'chase',
  'wave',
  'scan',
] as const
export type WindowLight = 'auto' | 'on' | 'white' | 'off'
export type SceneLook = {
  indoor: WindowLight
  windows: Record<string, WindowLight>
  glow: 0 | 1 | 2
  halo: number
  products: boolean
  brightness: number
  spill: number
  palette: 'original' | keyof typeof productPalettes
  effect: (typeof productEffects)[number]
  speed: number
}

function bounded(v: unknown, low = 0, high = 2) {
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(high, Math.max(low, v)) : 1
}
function isWindow(v: unknown): v is WindowLight {
  return v === 'auto' || v === 'off' || v === 'white' || v === 'on'
}
export function normalizeSceneLook(value: unknown): SceneLook {
  const v = value as Partial<SceneLook> | null
  const windows: SceneLook['windows'] = {}
  if (v?.windows && typeof v.windows === 'object')
    for (const [id, mode] of Object.entries(v.windows))
      if (isWindow(mode) && id !== '__proto__') windows[id] = mode
  return {
    indoor: isWindow(v?.indoor) ? v.indoor : 'auto',
    windows,
    glow: v?.glow === 0 || v?.glow === 1 ? v.glow : 2,
    products: v?.products !== false,
    halo: bounded(v?.halo),
    brightness: bounded(v?.brightness),
    spill: bounded(v?.spill),
    speed: bounded(v?.speed, 0.25),
    palette:
      typeof v?.palette === 'string' && Object.hasOwn(productPalettes, v.palette)
        ? v.palette
        : 'original',
    effect: v?.effect && productEffects.includes(v.effect) ? v.effect : 'original',
  }
}

let raw: unknown
let normalized = normalizeSceneLook(undefined)
export function getSceneLook() {
  const { nodes, rootNodeIds } = useScene.getState()
  const id = rootNodeIds[0]!
  const value = useLiveNodeOverrides.getState().get(id)?.sceneLook ?? nodes[id]?.metadata.sceneLook
  if (value !== raw) {
    raw = value
    normalized = normalizeSceneLook(value)
  }
  return normalized
}

export function sunHeight(sky: SceneAtmosphereSource | null) {
  return sky?.sunDirection.y ?? (useViewer.getState().sceneTheme === 'night' ? -1 : 1)
}
export function duskAmount(sun: number) {
  const t = Math.min(1, Math.max(0, (0.12 - sun) / 0.26))
  return t * t * (3 - 2 * t)
}

export function indoorAmount(look: SceneLook, sun: number, id?: string) {
  const mode = id ? (look.windows[id] ?? look.indoor) : look.indoor
  if (mode === 'off') return 0
  return mode === 'auto' ? duskAmount(sun) : 1
}

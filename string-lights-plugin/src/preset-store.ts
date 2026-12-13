import { create } from 'zustand'
import { z } from 'zod'
import { LightSettings } from './schema'
import { colorPresets, effectPresets, type ColorPreset, type EffectPreset } from './presets'

const identity = {
  id: z.string().min(1).max(120),
  zh: z.string().trim().min(1).max(60),
  en: z.string().trim().min(1).max(60),
}
export const ColorPresetSchema = z
  .object({
    ...identity,
    holiday: z.enum([
      'general',
      'christmas',
      'halloween',
      'independence',
      'st-patrick',
      'valentine',
    ]),
    patch: LightSettings.pick({ colors: true, colorRule: true, blockSize: true }).strict(),
  })
  .strict()
export const EffectPresetSchema = z
  .object({
    ...identity,
    patch: LightSettings.pick({ brightness: true, effect: true, effectSpeed: true }).strict(),
  })
  .strict()
const LibrarySchema = z.object({
  colors: z.array(ColorPresetSchema).max(200),
  effects: z.array(EffectPresetSchema).max(200),
})
export type PresetLibrary = { colors: ColorPreset[]; effects: EffectPreset[] }
export const PRESET_STORAGE_KEY = 'pascal:string-light-presets:v1'
export function parsePresetLibrary(raw: unknown): PresetLibrary {
  return LibrarySchema.parse(raw)
}
export function mergePresets<P extends { id: string }>(builtins: P[], saved: P[]): P[] {
  const merged = new Map(builtins.map((p) => [p.id, p]))
  for (const preset of saved) merged.set(preset.id, preset)
  return [...merged.values()]
}
export const usePresetLibrary = create<PresetLibrary>(() => ({ colors: [], effects: [] }))
let loaded = false
let endpoint: string | undefined
let revision = ''
let reading: Promise<void> | undefined
export function setSharedPresetStorage(url: string) {
  endpoint = url
}
async function readShared() {
  if (!endpoint) return
  const response = await fetch(endpoint, { cache: 'no-store' })
  if (!response.ok) throw Error('Preset library unavailable')
  const library = parsePresetLibrary(await response.json())
  revision = response.headers.get('etag') ?? ''
  usePresetLibrary.setState(library)
  const legacy = window.localStorage.getItem(PRESET_STORAGE_KEY)
  const marker = PRESET_STORAGE_KEY + ':shared'
  if (legacy && !window.localStorage.getItem(marker)) {
    const old = parsePresetLibrary(JSON.parse(legacy))
    await persist({
      colors: mergePresets(old.colors, library.colors),
      effects: mergePresets(old.effects, library.effects),
    })
    window.localStorage.setItem(marker, '1')
  }
  loaded = true
}
export async function refreshPresetLibrary() {
  if (!endpoint) { loadPresetLibrary(); return }
  reading ??= readShared().finally(() => { reading = undefined })
  return reading
}
export function loadPresetLibrary() {
  if (loaded || typeof window === 'undefined') return
  if (endpoint) { void refreshPresetLibrary().catch(() => {}); return }
  const raw = window.localStorage.getItem(PRESET_STORAGE_KEY)
  if (raw) usePresetLibrary.setState(parsePresetLibrary(JSON.parse(raw)))
  loaded = true
}
async function persist(next: PresetLibrary) {
  if (endpoint) {
    const response = await fetch(endpoint, {
      method: 'PUT', headers: { 'Content-Type': 'application/json', 'If-Match': revision },
      body: JSON.stringify(next),
    })
    if (!response.ok) throw Error(response.status === 409 ? 'PRESET_CONFLICT' : 'Preset save failed')
    revision = response.headers.get('etag') ?? ''
  } else window.localStorage.setItem(PRESET_STORAGE_KEY, JSON.stringify(next))
  usePresetLibrary.setState(next)
}
export function savePreset(kind: 'colors', preset: ColorPreset): Promise<void>
export function savePreset(kind: 'effects', preset: EffectPreset): Promise<void>
export async function savePreset(kind: keyof PresetLibrary, preset: ColorPreset | EffectPreset) {
  if (!loaded) await refreshPresetLibrary()
  const state = usePresetLibrary.getState()
  const next = parsePresetLibrary({
    ...state,
    [kind]: [...state[kind].filter((p) => p.id !== preset.id), preset],
  })
  await persist(next)
}
export async function resetPreset(kind: keyof PresetLibrary, id: string) {
  if (!loaded) await refreshPresetLibrary()
  const state = usePresetLibrary.getState()
  const next = { ...state, [kind]: state[kind].filter((p) => p.id !== id) }
  await persist(next)
}
export function currentPresets() {
  try {
    loadPresetLibrary()
  } catch {
    // An unavailable personal library must not disable the AI's built-in capabilities.
  }
  const saved = usePresetLibrary.getState()
  return {
    colors: mergePresets(colorPresets, saved.colors),
    effects: mergePresets(effectPresets, saved.effects),
  }
}

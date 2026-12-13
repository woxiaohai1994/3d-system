import { colorPresets, validPalette, type ColorPreset } from './model'
import { holidays, holidayPalettes } from './holiday-palettes'
import { normalizeHex } from './personal-presets'

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
export const singlePickerId = 'studio-single'
const tabKey = 'luma-studio-color-tabs-v1'
const standardIds = new Set(colorPresets.map((p) => p.id))
function singleColor(hex: string): ColorPreset {
  return {
    id: singlePickerId,
    zh: hex.toUpperCase(),
    en: hex,
    holiday: 'general',
    patch: { colors: [hex], colorRule: 'uniform' },
  }
}
function swatch(colors: string[]) {
  if (colors.length === 1) return colors[0]
  return (
    'linear-gradient(90deg,' +
    colors
      .map(
        (c, i) =>
          c + ' ' + (i * 100) / colors.length + '% ' + ((i + 1) * 100) / colors.length + '%',
      )
      .join(',') +
    ')'
  )
}
function colorStrip(p: ColorPreset) {
  const strip = document.createElement('i')
  strip.style.background = swatch(p.patch.colors)
  strip.className = 'combo-sample'
  strip.setAttribute('aria-hidden', 'true')
  return strip
}
function searchText(value: string) {
  return value
    .toLowerCase()
    .normalize('NFKD')
    .replace(/\p{Mark}/gu, '')
    .replace(/['’]/g, '')
    .replace(/[.-]/g, ' ')
}
export function setupPalettePicker(library: () => ColorPreset[], apply: (p: ColorPreset) => void) {
  let single = library().find((p) => p.id === 'warm-white') ?? singleColor('#ffe2a0')
  let combo = library().find((p) => p.id === 'us-holiday-independence') ?? holidayPalettes[0]
  try {
    const previous = JSON.parse(localStorage.getItem(tabKey) || '{}')
    if (validPalette(previous.single) && previous.single.patch.colors.length === 1)
      single = previous.single
    if (validPalette(previous.combo) && previous.combo.patch.colors.length > 1)
      combo = previous.combo
  } catch {}
  const picker = $<HTMLInputElement>('single-picker')
  const hex = $<HTMLInputElement>('single-hex')
  const comboPicker = $('combo-picker')
  const trigger = $<HTMLButtonElement>('choose-combo')
  const menu = $('combo-menu')
  const search = $<HTMLInputElement>('combo-search')
  const list = $('combo-list')
  let shown: ColorPreset | undefined
  function closeMenu() {
    menu.hidden = true
    trigger.setAttribute('aria-expanded', 'false')
  }
  function renderList() {
    const terms = searchText(search.value).trim().split(/\s+/).filter(Boolean)
    const remaining = new Map(library().map((p) => [p.id, p]))
    const sections = holidays.map((h) => {
      const items: ColorPreset[] = []
      for (const preset of h.palettes) {
        const p = remaining.get(preset.id)
        if (p) items.push(p)
        remaining.delete(preset.id)
      }
      return { id: h.id, name: h.name, keywords: h.keywords, items }
    })
    const extra = ['我的配色', '共享预设', '灯串插件预设'].map((name) => ({
      id: name,
      name,
      keywords: name,
      items: [] as ColorPreset[],
    }))
    for (const p of remaining.values()) {
      const standard = standardIds.has(p.id)
      if (p.id === singlePickerId || (standard && p.patch.colors.length === 1)) continue
      const holidayId = p.holiday === 'st-patrick' ? 'st-patricks' : p.holiday
      const section = p.id.startsWith('user-')
        ? extra[0]
        : (sections.find((h) => h.id === holidayId) ?? (standard ? extra[2] : extra[1]))
      section.items.push(p)
    }
    list.replaceChildren()
    // Keep personal and shared work within reach below the five featured holidays.
    const ordered = [...sections.slice(0, 5), ...extra, ...sections.slice(5)]
    for (const group of ordered) {
      const items = group.items.filter((p) => {
        const text = searchText([group.keywords, p.zh, p.en, p.id, ...p.patch.colors].join(' '))
        return terms.every((t) => text.includes(t))
      })
      if (!items.length) continue
      let container: HTMLElement = list
      if (group.items.length > 1 || extra.includes(group)) {
        const details = document.createElement('details')
        details.dataset.section = group.id
        details.open = terms.length > 0
        const heading = document.createElement('summary')
        const title = document.createElement('span')
        title.textContent = group.name
        const count = document.createElement('small')
        count.textContent = items.length + ' 款'
        const selected = items.find((p) => p.id === shown?.id)
        heading.append(colorStrip(selected ?? items[0]), title, count)
        details.append(heading)
        list.append(details)
        container = details
      }
      for (const p of items) {
        const btn = document.createElement('button')
        btn.type = 'button'
        btn.dataset.combo = p.id
        btn.setAttribute('aria-pressed', String(p.id === shown?.id))
        const title = document.createElement('span')
        const prefix = group.name + ' · '
        title.textContent =
          container !== list && p.zh.startsWith(prefix) ? p.zh.slice(prefix.length) : p.zh
        btn.setAttribute('aria-label', p.zh)
        btn.append(colorStrip(p), title)
        btn.onclick = () => {
          apply(p)
          closeMenu()
          const returnFocus = p.patch.colors.length === 1 ? $('single-tab') : trigger
          returnFocus.focus({ preventScroll: true })
        }
        container.append(btn)
      }
    }
    if (!list.childElementCount) list.textContent = '没有匹配的配色。'
  }
  $('single-tab').onclick = () => apply(single)
  $('combo-tab').onclick = () => apply(combo)
  picker.oninput = () => apply(singleColor(picker.value))
  hex.oninput = () => {
    hex.setCustomValidity('')
    if (/^#?[0-9a-f]{6}$/i.test(hex.value)) apply(singleColor(normalizeHex(hex.value)!))
  }
  hex.onchange = () => {
    const color = normalizeHex(hex.value)
    if (color) {
      apply(singleColor(color))
      hex.value = color.toUpperCase()
    } else {
      hex.value = single.patch.colors[0].toUpperCase()
    }
  }
  hex.onkeydown = (e) => {
    if (e.key === 'Enter') hex.blur()
  }
  trigger.onclick = () => {
    if (!menu.hidden) return closeMenu()
    search.value = ''
    renderList()
    menu.hidden = false
    trigger.setAttribute('aria-expanded', 'true')
    list.scrollTop = 0
    search.focus({ preventScroll: true })
  }
  search.oninput = renderList
  comboPicker.onkeydown = (e) => {
    if (menu.hidden || e.isComposing) return
    if (e.key === 'Escape') {
      e.preventDefault()
      closeMenu()
      trigger.focus({ preventScroll: true })
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      const options = Array.from(
        list.querySelectorAll<HTMLElement>(':scope > button, summary, details[open] > button'),
      )
      const current = options.indexOf(document.activeElement as HTMLElement)
      if (e.key === 'ArrowDown' && e.target === search && search.value.trim()) {
        const firstMatch = options.find((el) => el.matches('button'))
        firstMatch?.focus()
        return
      }
      const next = e.key === 'ArrowDown' ? Math.min(current + 1, options.length - 1) : current - 1
      const target = options[next] ?? search
      target.focus()
    } else if (e.key === 'Enter' && e.target === search) {
      e.preventDefault()
      const first = list.querySelector<HTMLElement>(':scope > button, details[open] > button')
      if (search.value.trim()) first?.click()
      else {
        const top = list.querySelector<HTMLElement>('summary,button')
        top?.focus()
        top?.click()
      }
    }
  }
  function closeFromOutside(e: Event) {
    if (!menu.hidden && !comboPicker.contains(e.target as Node)) closeMenu()
  }
  document.addEventListener('pointerdown', closeFromOutside)
  document.addEventListener('focusin', closeFromOutside)
  return (p: ColorPreset) => {
    if (shown === p) return
    shown = p
    const mono = p.patch.colors.length === 1
    if (mono) closeMenu()
    if (mono) single = p
    else combo = p
    $('single-controls').hidden = !mono
    $('combo-controls').hidden = mono
    $('single-tab').setAttribute('aria-pressed', String(mono))
    $('combo-tab').setAttribute('aria-pressed', String(!mono))
    picker.value = single.patch.colors[0]
    if (document.activeElement !== hex) hex.value = picker.value.toUpperCase()
    $('combo-label').textContent = combo.zh
    $('combo-strip').style.background = swatch(combo.patch.colors)
    $('field-balance').closest<HTMLElement>('.slider-row')!.hidden = mono
    try {
      localStorage.setItem(tabKey, JSON.stringify({ single, combo }))
    } catch {}
  }
}

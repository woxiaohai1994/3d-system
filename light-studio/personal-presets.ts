import { validPalette, validEffect, type ColorPreset, type Settings } from './model'

const palettePrefix = 'luma:user-palette:'
const lookPrefix = 'luma:user-look:'
type Look = { id: string; name: string; settings: Settings }
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
export const materialNames: Record<Settings['material'], string> = {
  clear: '透明玻璃',
  frosted: '磨砂玻璃',
  flat: '纯色',
}
function entries<T>(prefix: string): T[] {
  try {
    return Object.keys(localStorage)
      .filter((k) => k.startsWith(prefix))
      .flatMap((k) => {
        try {
          const value = JSON.parse(localStorage.getItem(k)!)
          return value && value.id === k.slice(prefix.length) ? [value] : []
        } catch {
          return []
        }
      })
  } catch {
    return []
  }
}
export function normalizeHex(text: string) {
  let value = text.trim().replace(/^#/, '')
  if (/^[\da-f]{3}$/i.test(value)) value = [...value].map((c) => c + c).join('')
  return /^[\da-f]{6}$/i.test(value) ? '#' + value.toLowerCase() : null
}
export function personalColors() {
  return entries<ColorPreset>(palettePrefix).filter(
    (p) => validPalette(p) && p.id.startsWith('user-'),
  )
}
export function setupPersonal(
  get: () => Settings,
  useColor: (p: ColorPreset) => void,
  useLook: (s: Settings) => void,
  notify: (text: string) => void,
) {
  const paletteDialog = $<HTMLDialogElement>('palette-dialog')
  const lookDialog = $<HTMLDialogElement>('look-dialog')
  const name = $<HTMLInputElement>('palette-name')
  const lookName = $<HTMLInputElement>('look-name')
  const rule = $<HTMLSelectElement>('color-rule')
  const block = $<HTMLInputElement>('block-size')
  let stops: string[] = []
  let editing: ColorPreset
  function store(prefix: string, id: string, record: unknown) {
    try {
      localStorage.setItem(prefix + id, JSON.stringify(record))
      return true
    } catch {
      notify('浏览器无法保存，请检查可用空间和存储权限。')
      return false
    }
  }
  function renderStops() {
    const list = $('color-stops')
    list.replaceChildren()
    stops.forEach((hex, i) => {
      const row = document.createElement('div')
      row.className = 'stop-row'
      const picker = document.createElement('input')
      picker.type = 'color'
      picker.value = hex
      const value = document.createElement('input')
      value.type = 'text'
      value.value = hex
      value.maxLength = 7
      value.required = true
      picker.setAttribute('aria-label', '选择颜色 ' + (i + 1))
      value.setAttribute('aria-label', '颜色 ' + (i + 1) + ' HEX')
      value.oninput = () => {
        const c = normalizeHex(value.value)
        value.setCustomValidity(c ? '' : '请输入 3 位或 6 位十六进制颜色')
        if (c) {
          stops[i] = c
          picker.value = c
        }
      }
      value.onblur = () => {
        if (normalizeHex(value.value)) value.value = stops[i]
      }
      picker.oninput = () => {
        stops[i] = picker.value
        value.value = picker.value
        value.setCustomValidity('')
      }
      row.append(picker, value)
      for (const [symbol, title, delta] of [
        ['↑', '上移', -1],
        ['↓', '下移', 1],
        ['×', '移除', 0],
      ] as const) {
        const button = document.createElement('button')
        button.type = 'button'
        button.textContent = symbol
        button.setAttribute('aria-label', title + '颜色 ' + (i + 1))
        button.title = title
        button.disabled = delta ? i + delta < 0 || i + delta >= stops.length : stops.length === 1
        button.onclick = () => {
          if (delta) [stops[i], stops[i + delta]] = [stops[i + delta], stops[i]]
          else stops.splice(i, 1)
          renderStops()
        }
        row.append(button)
      }
      list.append(row)
    })
    $<HTMLButtonElement>('add-stop').disabled = stops.length >= 12
  }
  $('edit-palette').onclick = () => {
    editing = get().color
    stops = [...editing.patch.colors]
    rule.value = editing.patch.colorRule
    block.value = String(editing.patch.blockSize ?? 3)
    $('block-field').hidden = rule.value !== 'blocks'
    name.value = editing.id.startsWith('user-') ? editing.zh : editing.zh + ' · 自定义'
    name.setCustomValidity('')
    renderStops()
    paletteDialog.showModal()
    name.select()
  }
  rule.onchange = () => ($('block-field').hidden = rule.value !== 'blocks')
  $('add-stop').onclick = () => {
    stops.push('#ffffff')
    if (rule.value === 'uniform') rule.value = 'sequence'
    renderStops()
  }
  name.oninput = () => name.setCustomValidity('')
  const requireName = (el: HTMLInputElement) => {
    if (el.value.trim()) return true
    el.setCustomValidity('请输入名称')
    el.reportValidity()
    return false
  }
  $<HTMLFormElement>('palette-form').onsubmit = (e) => {
    e.preventDefault()
    if (!requireName(name)) return
    const title = name.value.trim()
    const id =
      editing.id.startsWith('user-') && editing.zh === title
        ? editing.id
        : 'user-' + crypto.randomUUID()
    if (personalColors().some((p) => p.zh === title && p.id !== id)) {
      name.setCustomValidity('此名称已使用，请换一个名称。')
      name.reportValidity()
      return
    }
    const color: ColorPreset = {
      id,
      zh: title,
      en: title,
      holiday: 'general',
      patch: {
        colors: [...stops],
        colorRule: rule.value as ColorPreset['patch']['colorRule'],
        blockSize: Math.max(1, Math.min(100, Math.round(+block.value) || 3)),
      },
    }
    if (!store(palettePrefix, id, color)) return
    useColor(color)
    paletteDialog.close()
  }
  function renderLooks() {
    const list = $('saved-looks')
    list.replaceChildren()
    const items = entries<Look>(lookPrefix).filter(
      (l) => l.name && validPalette(l.settings?.color) && validEffect(l.settings?.mode),
    )
    if (!items.length) {
      const p = document.createElement('p')
      p.className = 'subtle'
      p.textContent = '将常用的配色、材质和导出设置存到此浏览器。'
      list.append(p)
    }
    for (const look of items.sort((a, b) => a.name.localeCompare(b.name, 'zh'))) {
      const item = document.createElement('div')
      item.className = 'look-item'
      const apply = document.createElement('button')
      apply.type = 'button'
      apply.className = 'look-apply'
      const title = document.createElement('strong')
      title.textContent = look.name
      const detail = document.createElement('small')
      detail.textContent = [
        materialNames[look.settings.material],
        look.settings.color.zh,
        look.settings.mode.zh,
      ].join(' · ')
      apply.append(title, detail)
      apply.onclick = () => {
        useLook(structuredClone(look.settings))
        notify('已应用「' + look.name + '」')
      }
      const remove = document.createElement('button')
      remove.type = 'button'
      remove.textContent = '移除'
      remove.className = 'text-action'
      remove.setAttribute('aria-label', '移除预设 ' + look.name)
      remove.onclick = () => {
        if (confirm('移除预设「' + look.name + '」？')) {
          localStorage.removeItem(lookPrefix + look.id)
          renderLooks()
        }
      }
      item.append(apply, remove)
      list.append(item)
    }
  }
  $('save-look').onclick = () => {
    const s = get()
    lookName.value = ''
    lookName.setCustomValidity('')
    $('look-summary').textContent = [
      s.color.zh,
      materialNames[s.material],
      s.mode.zh,
      s.mode.patch.effect === 'steady' ? s.hold + ' 秒' : s.speed + '× · ' + s.loops + ' 轮',
      s.fps + ' fps',
    ].join(' · ')
    lookDialog.showModal()
    lookName.focus()
  }
  lookName.oninput = () => lookName.setCustomValidity('')
  $<HTMLFormElement>('look-form').onsubmit = (e) => {
    e.preventDefault()
    if (!requireName(lookName)) return
    const title = lookName.value.trim()
    const previous = entries<Look>(lookPrefix).find((l) => l.name === title)
    if (previous && !confirm('更新已有预设「' + title + '」？')) return
    const id = previous?.id ?? crypto.randomUUID()
    if (!store(lookPrefix, id, { id, name: title, settings: get() })) return
    lookDialog.close()
    renderLooks()
    notify('已保存「' + title + '」')
  }
  document
    .querySelectorAll<HTMLButtonElement>('[data-close]')
    .forEach((b) => (b.onclick = () => b.closest('dialog')!.close()))
  renderLooks()
  window.addEventListener('storage', (e) => {
    if (!e.key || e.key.startsWith(lookPrefix)) renderLooks()
  })
}

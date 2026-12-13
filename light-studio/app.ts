import { OrbRenderer } from './renderer'
import {
  backgrounds,
  colorPresets,
  effectPresets,
  mergeLibrary,
  maxLoops,
  normalizeLoops,
  timing,
  validPalette,
  validEffect,
  type Settings,
} from './model'
import { exportMovie } from './export-client'
import { materialNames, personalColors, setupPersonal } from './personal-presets'
import { setupPalettePicker, singlePickerId } from './palette-picker'
import { holidayPalettes } from './holiday-palettes'

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const paths = {
  tune: '<path d="M3 6h8m5 0h5M3 12h2m5 0h11M3 18h10m5 0h3"/><circle cx="13.5" cy="6" r="2.5"/><circle cx="7.5" cy="12" r="2.5"/><circle cx="15.5" cy="18" r="2.5"/>',
  reset: '<path d="M4 9a8 8 0 1 1 0 7M4 4v5h5"/>',
  film: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 4v16M17 4v16M3 9h4m-4 6h4m10-6h4m-4 6h4"/>',
  chevron: '<path d="m6 9 6 6 6-6"/>',
  download: '<path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/>',
  alpha:
    '<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M3 12h18M12 3v18"/><path d="M4 4h8v8H4zm8 8h8v8h-8" fill="currentColor" stroke="none"/>',
  pause: '<path d="M8 5v14m8-14v14" stroke-width="3.1"/>',
  play: '<path d="m8 4 12 8-12 8z" fill="currentColor" stroke="none"/>',
  expand: '<path d="M8 3H3v5m13-5h5v5m0 8v5h-5M3 16v5h5"/>',
}
const icon = (name: string) =>
  '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">' + paths[name] + '</svg>'
document
  .querySelectorAll<HTMLElement>('[data-icon]')
  .forEach((i) => (i.innerHTML = icon(i.dataset.icon!)))
$('expand').innerHTML = icon('expand')
let noticeTimer = 0
function notice(message: string) {
  const el = $('notice')
  el.textContent = message
  el.hidden = false
  clearTimeout(noticeTimer)
  noticeTimer = window.setTimeout(() => (el.hidden = true), 6500)
}
let colors = colorPresets
let modes = effectPresets
const baseline = {
  count: 12,
  size: 1,
  spacing: 1,
  glow: 1.2,
  balance: 0.85,
  saturation: 1,
  material: 'clear' as const,
}
const s: Settings = {
  ...baseline,
  background: 'dark',
  color: colors[1],
  mode: modes.find((m) => m.id === 'waves')!,
  speed: 1,
  loops: 1,
  hold: 3,
  fps: 30,
  width: 1920,
}
let gpu: OrbRenderer | undefined
let running = true,
  position = 0,
  previous = performance.now(),
  lastMini = -Infinity
let activeExport: AbortController | undefined
const key = 'luma-studio-settings-v1'
let updatePicker: ReturnType<typeof setupPalettePicker>
const specs = [
  { key: 'count', name: '圆球数量', min: 1, max: 32, step: 1, format: (n: number) => n + ' 颗' },
  { key: 'size', name: '圆球大小', min: 0.45, max: 1.65, step: 0.05, format: pct },
  { key: 'spacing', name: '灯球间距', min: 0.55, max: 1.3, step: 0.05, format: pct },
  { key: 'glow', name: '光晕强度', min: 0, max: 2, step: 0.05, format: pct },
  { key: 'saturation', name: '饱和度', min: 0, max: 2, step: 0.05, format: pct },
  { key: 'balance', name: '多色亮度均衡', min: 0, max: 1, step: 0.05, format: pct },
] as const
function pct(n: number) {
  return Math.round(n * 100) + '%'
}
function save() {
  try {
    localStorage.setItem(
      key,
      JSON.stringify({
        ...s,
        color: s.color.id,
        mode: s.mode.id,
        savedColor: colors.includes(s.color) ? undefined : s.color,
        savedEffect: modes.includes(s.mode) ? undefined : s.mode,
      }),
    )
  } catch {}
}
function restore() {
  try {
    const v = JSON.parse(localStorage.getItem(key) || '{}')
    s.color = colors.find((c) => c.id === v.color) ?? s.color
    s.mode = modes.find((m) => m.id === v.mode) ?? s.mode
    if (validPalette(v.savedColor) && v.savedColor.id === v.color) s.color = v.savedColor
    if (validEffect(v.savedEffect) && v.savedEffect.id === v.mode) s.mode = v.savedEffect
    if (s.color.id !== singlePickerId && !colors.some((c) => c.id === s.color.id))
      colors = mergeLibrary(colors, [s.color])
    if (!modes.some((m) => m.id === s.mode.id)) modes = mergeLibrary(modes, [s.mode])
    for (const d of specs)
      if (Number.isFinite(v[d.key]) && v[d.key] >= d.min && v[d.key] <= d.max)
        s[d.key] = Number((d.min + Math.round((v[d.key] - d.min) / d.step) * d.step).toFixed(2))
    if (Number.isFinite(v.speed) && v.speed >= 0.25 && v.speed <= 4)
      s.speed = Math.round(v.speed * 4) / 4
    s.loops = normalizeLoops(v.loops)
    if (Number.isInteger(v.hold) && v.hold >= 1 && v.hold <= 99) s.hold = v.hold
    if ([24, 25, 30, 60].includes(v.fps)) s.fps = v.fps
    if ([1920, 1280].includes(v.width)) s.width = v.width
    if (Object.hasOwn(materialNames, v.material)) s.material = v.material
    if (Object.hasOwn(backgrounds, v.background)) s.background = v.background
  } catch {}
}
const miniatures = new Map<string, CanvasRenderingContext2D>()
const miniSurface = document.createElement('canvas')
let miniRenderer: OrbRenderer | undefined
function modeCards() {
  miniatures.clear()
  const order = [
    'waves',
    'chase',
    'breathe',
    'sparkle',
    'sequential',
    'slow-fade',
    'combination',
    'steady',
  ]
  const sorted = [...modes].sort(
    (a, b) =>
      (order.includes(a.id) ? order.indexOf(a.id) : 99) -
      (order.includes(b.id) ? order.indexOf(b.id) : 99),
  )
  const grid = $('modes')
  for (const m of sorted) {
    const btn = document.createElement('button')
    btn.className = 'mode'
    btn.type = 'button'
    btn.dataset.preset = m.id
    btn.innerHTML =
      '<canvas class="miniature" aria-hidden="true"></canvas><span class="mode-info"><span class="mode-name"></span><span class="mode-en"></span></span><span class="selected-tick" aria-hidden="true">✓</span>'
    btn.querySelector('.mode-name')!.textContent = m.zh
    btn.querySelector('.mode-en')!.textContent = m.en
    const ctx = btn.querySelector('canvas')!.getContext('2d')
    if (ctx) miniatures.set(m.id, ctx)
    btn.onclick = () => {
      s.mode = m
      position = 0
      sync()
      save()
    }
    grid.append(btn)
  }
  $('preset-total').textContent = modes.length + ' 种模式'
}
function fill(el: HTMLInputElement) {
  el.style.setProperty('--fill', pct((+el.value - +el.min) / (+el.max - +el.min)))
}
function controls() {
  document.querySelectorAll<HTMLButtonElement>('[data-material]').forEach((btn) => {
    btn.onclick = () => {
      s.material = btn.dataset.material as Settings['material']
      sync()
      save()
    }
  })
  for (const d of specs) {
    const group = document.createElement('div')
    group.className = 'slider-row'
    const label = document.createElement('label')
    label.className = 'slider-label'
    label.htmlFor = 'field-' + d.key
    label.textContent = d.name
    const out = document.createElement('output')
    out.id = 'out-' + d.key
    label.append(out)
    const input = document.createElement('input')
    input.id = label.htmlFor
    input.type = 'range'
    input.min = String(d.min)
    input.max = String(d.max)
    input.step = String(d.step)
    input.oninput = () => {
      s[d.key] = +input.value
      sync()
      save()
    }
    group.append(label, input)
    if (d.key === 'saturation' || d.key === 'balance') $('color-tuning').append(group)
    else $('speed-row').before(group)
  }
  for (const field of ['fps', 'width'] as const) {
    const el = $<HTMLSelectElement>(field)
    el.onchange = () => {
      s[field] = +el.value
      sync()
      save()
    }
  }
  const speed = $<HTMLInputElement>('speed')
  speed.oninput = () => {
    s.speed = Number(speed.value)
    sync()
    save()
  }
  const loops = $<HTMLInputElement>('loops')
  loops.oninput = () => {
    s[s.mode.patch.effect === 'steady' ? 'hold' : 'loops'] = Number(loops.value)
    sync()
    save()
  }
  $('reset').onclick = () => {
    Object.assign(s, baseline)
    s.color = colors.find((c) => c.id === 'warm-white') ?? colors[0]
    sync()
    save()
  }
  for (const id of ['dark', 'light', 'checker'] as const) {
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.dataset.bg = id
    btn.innerHTML = '<span class="bg-icon ' + id + '"></span>' + backgrounds[id].label
    btn.onclick = () => {
      s.background = id
      sync()
      save()
    }
    $('backgrounds').append(btn)
  }
  $('play').onclick = () => {
    running = !running
    previous = performance.now()
    sync()
  }
  const seek = $<HTMLInputElement>('seek')
  seek.oninput = () => {
    position = +seek.value / 1000
    previous = performance.now()
    paintPreview()
    paintMinis(position * timing(s).seconds)
  }
  $('expand').onclick = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else await $('stage').parentElement!.requestFullscreen()
    } catch {
      notice('当前浏览器不支持全屏。')
    }
  }
  $('cancel-export').onclick = () => activeExport?.abort()
  $('export-btn').onclick = beginExport
}
function sync() {
  document
    .querySelectorAll<HTMLElement>('[data-material]')
    .forEach((el) => el.setAttribute('aria-pressed', String(el.dataset.material === s.material)))
  for (const d of specs) {
    const el = $<HTMLInputElement>('field-' + d.key)
    el.value = String(s[d.key])
    fill(el)
    $('out-' + d.key).textContent = d.format(s[d.key])
  }
  for (const field of ['fps', 'width'] as const)
    $<HTMLSelectElement>(field).value = String(s[field])
  const steady = s.mode.patch.effect === 'steady'
  const speed = $<HTMLInputElement>('speed'),
    loops = $<HTMLInputElement>('loops')
  speed.value = String(s.speed)
  $('steady-speed-note').hidden = !steady
  if (steady) speed.setAttribute('aria-describedby', 'steady-speed-note')
  else speed.removeAttribute('aria-describedby')
  speed.setAttribute('aria-valuetext', s.speed + ' 倍')
  loops.max = String(steady ? 99 : maxLoops)
  loops.value = String(steady ? s.hold : s.loops)
  $('repeat-label').textContent = steady ? '持续秒数' : '循环次数'
  $('out-speed').textContent = s.speed + '×'
  $('out-loops').textContent = loops.value + (steady ? ' 秒' : ' 轮')
  fill(speed)
  fill(loops)
  updatePicker(s.color)
  document
    .querySelectorAll<HTMLElement>('[data-preset]')
    .forEach((el) => el.setAttribute('aria-pressed', String(el.dataset.preset === s.mode.id)))
  document
    .querySelectorAll<HTMLElement>('#backgrounds button')
    .forEach((el) => el.setAttribute('aria-pressed', String(el.dataset.bg === s.background)))
  $('stage').dataset.bg = s.background
  const bgLabel = backgrounds[s.background].label
  $('export-background').textContent =
    s.background === 'checker' ? 'Alpha 透明通道' : bgLabel + '背景'
  $('export-label').textContent =
    location.protocol === 'file:' ? '通过启动器导出视频' : '导出' + bgLabel + '背景视频'
  $('stage-effect').textContent = s.mode.zh
  $('stage-en').textContent = s.mode.en
  $('stage-spec').textContent = s.width + ' × ' + (s.width * 9) / 16
  $('play-rate').textContent = steady ? '—' : s.speed + '×'
  $('period').textContent = timing(s).seconds.toFixed(2) + 's'
  $('total').textContent = timing(s).total.toFixed(2) + ' s'
  $('play').innerHTML = icon(running ? 'pause' : 'play')
  $('play').setAttribute('aria-label', running ? '暂停预览' : '播放预览')
  $('live-label').textContent = running ? '实时预览' : '已暂停'
  $('live-dot').classList.toggle('paused', !running)
  paintPreview()
  paintMinis(position * timing(s).seconds)
}
function paintPreview() {
  gpu?.draw(s, position)
  const seek = $<HTMLInputElement>('seek')
  seek.value = String(Math.round(position * 1000))
  fill(seek)
  $('clock').textContent = (position * timing(s).seconds).toFixed(2) + 's'
}
function paintMinis(time: number) {
  if (!miniRenderer) return
  const dpr = Math.min(2, window.devicePixelRatio || 1)
  const settings: Settings = { ...s, count: 10, material: 'flat', background: 'checker' }
  for (const m of modes) {
    const ctx = miniatures.get(m.id)
    if (!ctx) continue
    const { canvas } = ctx
    const w = Math.round(canvas.clientWidth * dpr),
      h = Math.round(canvas.clientHeight * dpr)
    if (!w || !h) continue
    if (canvas.width !== w) canvas.width = w
    if (canvas.height !== h) canvas.height = h
    settings.mode = m
    const phase = m.id === s.mode.id ? position : (time / timing(settings).seconds) % 1
    miniRenderer.resize(w, h)
    miniRenderer.draw(settings, phase, dpr)
    ctx.globalCompositeOperation = 'copy'
    ctx.drawImage(miniSurface, 0, 0)
  }
}
function tick(now: number) {
  if (running && !document.hidden) {
    position = (position + (now - previous) / 1000 / timing(s).seconds) % 1
    paintPreview()
    if (now - lastMini > 100) {
      paintMinis(now / 1000)
      lastMini = now
    }
  }
  previous = now
  requestAnimationFrame(tick)
}
async function beginExport() {
  if (location.protocol === 'file:') {
    notice('请解压 Windows 完整版，双击「启动灯效工作台.bat」后导出视频。')
    return
  }
  if (activeExport || !gpu) return
  const controller = new AbortController()
  activeExport = controller
  const snapshot = { ...s }
  const btn = $<HTMLButtonElement>('export-btn')
  const link = $<HTMLAnchorElement>('download')
  link.hidden = true
  btn.disabled = true
  $('progress').hidden = false
  const report = (value: number, label: string) => {
    document.querySelector('progress')!.value = value
    $('job-text').textContent = label
  }
  const bgLabel = backgrounds[snapshot.background].label
  report(0, '正在准备' + bgLabel + '画布…')
  try {
    const url = await exportMovie(snapshot, report, controller.signal)
    const name = [
      '光序',
      bgLabel + '背景',
      materialNames[snapshot.material],
      snapshot.color.zh,
      snapshot.mode.zh,
      snapshot.mode.patch.effect === 'steady'
        ? snapshot.hold + '秒'
        : snapshot.speed + '倍-' + snapshot.loops + '轮',
      snapshot.fps + 'fps',
    ].join('-')
    link.href = url + '?name=' + encodeURIComponent(name)
    link.download = name + '.mov'
    link.hidden = false
    link.click()
    notice(bgLabel + '背景视频已生成。')
  } catch (e) {
    notice(e.message || '导出失败，请重试。')
  } finally {
    activeExport = undefined
    btn.disabled = false
    $('progress').hidden = true
  }
}
async function start() {
  try {
    const saved =
      location.protocol === 'file:'
        ? { colors: [], effects: [] }
        : await fetch('/api/presets').then((res) => {
            if (!res.ok) throw Error()
            return res.json()
          })
    colors = mergeLibrary(colorPresets, saved.colors.filter(validPalette))
    modes = mergeLibrary(effectPresets, saved.effects.filter(validEffect))
  } catch {
    notice('共享预设读取失败，已载入内置预设。')
  }
  colors = mergeLibrary([...colors, ...holidayPalettes], personalColors())
  s.color = colors.find((p) => p.id === 'warm-white') ?? colors[0]
  s.mode = modes.find((p) => p.id === 'waves') ?? modes[0]
  restore()
  modeCards()
  updatePicker = setupPalettePicker(
    () => colors,
    (p) => {
      s.color = p
      sync()
      save()
    },
  )
  controls()
  setupPersonal(
    () => s,
    (p) => {
      colors = mergeLibrary(colors, [p])
      s.color = p
      sync()
      save()
    },
    (saved) => {
      Object.assign(s, saved, {
        saturation: saved.saturation ?? baseline.saturation,
        loops: normalizeLoops(saved.loops),
        background: Object.hasOwn(backgrounds, saved.background) ? saved.background : s.background,
      })
      if (s.color.id !== singlePickerId && !colors.some((c) => c.id === s.color.id)) {
        colors = mergeLibrary(colors, [s.color])
      }
      if (!modes.some((m) => m.id === s.mode.id)) {
        modes = mergeLibrary(modes, [s.mode])
        $('modes').replaceChildren()
        modeCards()
      }
      position = 0
      sync()
      save()
    },
    notice,
  )
  if (location.protocol === 'file:') {
    document.querySelector('.engine')!.textContent = '本地预览'
  }
  try {
    const canvas = $<HTMLCanvasElement>('preview')
    gpu = new OrbRenderer(canvas)
    // All cards share one small GPU surface. Each displays a copy of the same
    // flat-material renderer used for the large preview and transparent movies.
    miniRenderer = new OrbRenderer(miniSurface)
    const resize = () => {
      const r = canvas.getBoundingClientRect()
      const dpr = Math.min(2, window.devicePixelRatio || 1)
      gpu!.resize(Math.max(1, Math.round(r.width * dpr)), Math.max(1, Math.round(r.height * dpr)))
      paintPreview()
      paintMinis(position * timing(s).seconds)
    }
    new ResizeObserver(resize).observe(canvas)
    resize()
  } catch (e) {
    running = false
    $<HTMLButtonElement>('export-btn').disabled = true
    notice('WebGL 初始化失败，请启用浏览器图形加速后刷新。')
    console.error(e)
  }
  sync()
  previous = performance.now()
  requestAnimationFrame(tick)
  document.addEventListener('visibilitychange', () => {
    previous = performance.now()
  })
}
void start()

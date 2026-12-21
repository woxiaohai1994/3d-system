import { workspaceStyles } from './workspace-styles'

export function setupWorkspace(win) {
  const doc = win.document
  const body = doc.body
  body.id = 'studio'
  const host = getComputedStyle(win.frameElement)
  for (const token of ['foreground', 'sidebar', 'border', 'secondary']) {
    const value = host.getPropertyValue(`--${token}`)
    if (value) body.style.setProperty(`--editor-${token}`, value)
  }
  body.style.fontFamily = host.fontFamily
  const style = doc.createElement('style')
  style.textContent = workspaceStyles
  doc.head.append(style)
  const header = doc.querySelector('header')
  const panel = doc.querySelector('aside')
  panel.id = 'inspector'
  const stage = doc.getElementById('stage')
  const fit = doc.createElement('div')
  fit.id = 'finder'
  stage.before(fit)
  fit.append(stage)
  const top = doc.querySelector('.top')
  header.querySelector('.brand').replaceWith(doc.getElementById('returnEditor'))
  header.append(top)

  const actions = doc.createElement('div')
  actions.className = 'displayTools'
  actions.innerHTML = `<button type="button" id="screenMode" aria-label="全屏片场" title="全屏片场"><i data-i="Maximize2"></i><i data-i="Minimize2"></i></button>
    <button type="button" id="togglePanel" aria-controls="inspector">
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M15 4v16"/><path class="panelFill" d="M15 4h5v16h-5z" fill="currentColor" stroke="none"/></svg>
    </button>`
  doc.getElementById('clay').title = '白模'
  actions.prepend(doc.getElementById('undo'), doc.getElementById('clay'))
  header.append(actions)

  const clock = doc.getElementById('clock')
  const runner = doc.getElementById('runner')
  const hint = doc.getElementById('hint')
  const help = doc.createElement('div')
  help.id = 'cameraHelp'
  help.innerHTML = `<button type="button" aria-label="操作提示" aria-describedby="hint">
    <svg width="16" height="16" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.7" fill="none" stroke-linecap="round" aria-hidden="true"><rect x="2" y="5" width="20" height="14" rx="3"/><path d="M6 9h.1m3.9 0h.1m3.9 0h.1m3.9 0h.1M6 12h.1m3.9 0h.1m3.9 0h.1m3.9 0h.1M9 15h6"/></svg>
  </button>`
  clock.after(runner, help)
  const hintHome = doc.createComment('context hint')
  hint.before(hintHome)
  help.querySelector('button').onclick = (e) => e.currentTarget.focus()

  const screen = doc.getElementById('screenMode')
  const toggle = doc.getElementById('togglePanel')
  function syncScreen() {
    const full = doc.fullscreenElement === doc.documentElement
    screen.setAttribute('aria-pressed', String(full))
    screen.title = full ? '退出全屏' : '全屏片场'
    screen.setAttribute('aria-label', screen.title)
  }
  screen.hidden = !doc.fullscreenEnabled
  screen.onclick = async () => {
    try {
      if (doc.fullscreenElement) await doc.exitFullscreen()
      else await doc.documentElement.requestFullscreen()
    } catch {
      screen.title = '浏览器未允许切换全屏，点击重试'
    }
  }
  syncScreen()
  doc.addEventListener('fullscreenchange', syncScreen)

  const narrow = win.matchMedia('(max-width: 900px)')
  let compactOpen = false
  const folded = new Set()
  const view = () =>
    body.classList.contains('tuning')
      ? 'lens'
      : body.classList.contains('review')
        ? 'review'
        : body.classList.contains('onFloor')
          ? 'live'
          : body.dataset.page
  let current
  function syncPanel() {
    const live = body.classList.contains('onFloor')
    if (live && !help.contains(hint)) help.append(hint)
    if (!live && help.contains(hint)) hintHome.after(hint)
    const next = view()
    if (current !== next) {
      current = next
      compactOpen = false
    }
    const open = narrow.matches ? compactOpen : !folded.has(current)
    toggle.title = open ? '收起侧栏' : '展开侧栏'
    toggle.setAttribute('aria-label', toggle.title)
    toggle.setAttribute('aria-expanded', String(open))
    panel.hidden = !open
  }
  toggle.onclick = () => {
    if (narrow.matches) compactOpen = !compactOpen
    else if (folded.has(current)) folded.delete(current)
    else folded.add(current)
    syncPanel()
  }
  narrow.addEventListener('change', syncPanel)
  doc.addEventListener(
    'pointerdown',
    (e) => {
      if (
        compactOpen &&
        narrow.matches &&
        !panel.contains(e.target) &&
        !toggle.contains(e.target)
      ) {
        compactOpen = false
        syncPanel()
      }
    },
    true,
  )
  const observer = new win.MutationObserver(syncPanel)
  observer.observe(body, { attributes: true, attributeFilter: ['class', 'data-page'] })
  syncPanel()
  return () => observer.disconnect()
}

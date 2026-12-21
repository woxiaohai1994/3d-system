// HTML editing handles are projected into the same space as the floating
// action menu. Displace only their screen labels, never their world anchors.
type Frame = { x: number; y: number; width: number; height: number }
const gap = 4
const clamp = (n: number, a: number, b: number) => Math.max(a, Math.min(b, n))
const collides = (a: Frame, b: Frame) =>
  Math.abs(a.x - b.x) < (a.width + b.width) / 2 + gap - 0.01 &&
  Math.abs(a.y - b.y) < (a.height + b.height) / 2 + gap - 0.01

// Place the primary controls first. Prefer a short horizontal or vertical
// leader to the nearest free edge, limiting searches to the local cluster.
export function arrangeSelectionControls(
  controls: Frame[],
  width: number,
  height: number,
  menu?: Frame,
  hints?: Frame,
) {
  const placed: Frame[] = []
  for (const control of controls) {
    const at = (x: number, y: number) => ({
      ...control,
      x: clamp(x, control.width / 2 + gap, width - control.width / 2 - gap),
      y: clamp(y, control.height / 2 + gap, height - control.height / 2 - gap),
    })
    let best = at(control.x, control.y)
    if (placed.some((p) => collides(best, p))) {
      let cost = Infinity
      const consider = (x: number, y: number) => {
        const next = at(x, y)
        const d = (next.x - control.x) ** 2 + (next.y - control.y) ** 2
        if (d >= cost || placed.some((p) => collides(next, p))) return
        cost = d
        best = next
      }
      for (const p of placed) {
        const dx = (p.width + control.width) / 2 + gap,
          dy = (p.height + control.height) / 2 + gap
        for (const sign of [-1, 1]) {
          consider(p.x + sign * dx, control.y)
          consider(control.x, p.y + sign * dy)
          consider(p.x + sign * dx, p.y + dy)
          consider(p.x + sign * dx, p.y - dy)
        }
      }
    }
    placed.push(best)
  }
  const placePanel = (panel: Frame, top: number) => {
    const half = panel.height / 2
    const low = Math.min(height / 2, half + top)
    const high = Math.max(low, height - half - 84)
    const action = {
      ...panel,
      x: clamp(panel.x, panel.width / 2 + 8, width - panel.width / 2 - 8),
      y: clamp(panel.y, low, high),
    }
    const available = (y: number) =>
      y >= low && y <= high && !placed.some((p) => collides({ ...action, y }, p))
    if (!available(action.y)) {
      const options = placed.flatMap((p) => [
        p.y - (p.height / 2 + half + 12),
        p.y + (p.height / 2 + half + 12),
      ])
      options.sort((a, b) => Math.abs(a - action.y) - Math.abs(b - action.y))
      action.y = options.find(available) ?? action.y
    }
    placed.push(action)
  }
  if (menu) placePanel(menu, 64)
  if (hints) placePanel(hints, 150)
  return placed
}

// A single observer handles projected positions, camera moves and newly
// mounted handles. A static selection has no per-frame layout reads.
export function watchSelectionControls(root: HTMLElement) {
  const offsets = new WeakMap<HTMLElement, { x: number; y: number }>()
  const hud = root.ownerDocument.querySelector<HTMLElement>('[data-viewer-bounds]')
  let hint: HTMLElement | null = null
  let frame = 0
  const update = () => {
    frame = 0
    const handles = Array.from(root.querySelectorAll<HTMLElement>('[data-scene-handle]')).sort(
      (a, b) => Number(a.dataset.sceneHandle) - Number(b.dataset.sceneHandle),
    )
    const menu = root.querySelector<HTMLElement>('[data-selection-actions]')
    // The editor unmounts the menu for a drag. Preserve offsets until release.
    if (!handles.length || !menu) return
    const view = root.getBoundingClientRect()
    const measure = (element: HTMLElement) => {
      const r = element.getBoundingClientRect(),
        offset = offsets.get(element)
      return {
        x: r.left + r.width / 2 - view.left - (offset?.x ?? 0),
        y: r.top + r.height / 2 - view.top - (offset?.y ?? 0),
        width: r.width,
        height: r.height,
      }
    }
    const items = handles
      .map((element) => ({ element, rect: measure(element) }))
      .filter(
        ({ rect: r }) =>
          r.width && r.height && r.x >= 0 && r.x <= view.width && r.y >= 0 && r.y <= view.height,
      )
    const actions = measure(menu)
    // Passive HUD hints let clicks through, but can still hide a handle.
    const panel = hud?.querySelector<HTMLElement>('[data-contextual-hints]') ?? null
    if (panel !== hint) {
      if (hint) hint.style.marginTop = ''
      hint = panel
    }
    const hints = hint ? measure(hint) : undefined
    const layout = arrangeSelectionControls(
      items.map((i) => i.rect),
      view.width,
      view.height,
      actions,
      hints,
    )
    items.push({ element: menu, rect: actions })
    if (hint && hints) items.push({ element: hint, rect: hints })
    items.forEach(({ element, rect }, i) => {
      const x = Math.round(layout[i]!.x - rect.x),
        y = Math.round(layout[i]!.y - rect.y)
      const old = offsets.get(element)
      if (old?.x === x && old.y === y) return
      if (element === hint) {
        offsets.set(element, { x: 0, y })
        element.style.marginTop = y ? `${y}px` : ''
        return
      }
      offsets.set(element, { x, y })
      element.style.translate = x || y ? `${x}px ${y}px` : ''
      if (element === menu) return
      let line = element.querySelector<HTMLElement>('[data-control-leader]')
      if (!line && !(x || y)) return
      if (!line) {
        line = document.createElement('span')
        line.dataset.controlLeader = ''
        line.setAttribute('aria-hidden', 'true')
        line.style.cssText =
          'position:absolute;left:50%;top:50%;height:1px;transform-origin:left center;pointer-events:none;background:linear-gradient(to right,transparent 12px,#7657b5 12px);'
        element.append(line)
      }
      line.style.width = `${Math.hypot(x, y)}px`
      line.style.transform = `rotate(${Math.atan2(-y, -x)}rad)`
    })
  }
  const schedule = () => {
    if (!frame) frame = requestAnimationFrame(update)
  }
  const observer = new MutationObserver((records) => {
    // drei Html moves its direct child of the canvas container. Ignore
    // styles on descendants, including the label displacements we write.
    if (records.some((r) => r.type === 'childList' || r.target.parentNode === root)) schedule()
  })
  observer.observe(root, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ['style'],
  })
  if (hud) observer.observe(hud, { subtree: true, childList: true })
  const resize = new ResizeObserver(schedule)
  resize.observe(root)
  schedule()
  return () => {
    observer.disconnect()
    if (hint) hint.style.marginTop = ''
    resize.disconnect()
    cancelAnimationFrame(frame)
    for (const element of root.querySelectorAll<HTMLElement>(
      '[data-scene-handle],[data-selection-actions]',
    )) {
      if (!offsets.has(element)) continue
      element.style.translate = ''
      element.querySelector('[data-control-leader]')?.remove()
    }
  }
}

import { bezierCoordinate } from '@pascal-app/core'
import { retainViewportFrames, runViewportFrames } from '@pascal-app/viewer'
import * as T from 'three'
import { cameraNavigationSensitivity } from '../../lib/camera-navigation'
import { resolveTerrainGroundHit } from '../../lib/ground-surface'
import { levelFlight, walkLook } from '../editor/first-person/entry-view'
import { TAKE_FPS } from '../editor/first-person/take-timing'
import { icons } from './icons'
export function startStudio(window, host) {
  const setInterval = window.setInterval.bind(window),
    clearInterval = window.clearInterval.bind(window)
  const {
    document,
    Option,
    ResizeObserver,
    IntersectionObserver,
    HTMLElement,
    HTMLInputElement,
    HTMLTextAreaElement,
    HTMLSelectElement,
    Element,
    Event,
    MouseEvent,
    performance,
  } = window
  const setTimeout = window.setTimeout.bind(window),
    clearTimeout = window.clearTimeout.bind(window)
  function createElement([name, attrs, children = []]) {
    const el = document.createElementNS('http://www.w3.org/2000/svg', name)
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v)
    for (const child of children) el.append(createElement(child))
    return el
  }
  const $ = (id) => document.getElementById(id),
    icon = (k) => createElement(icons[k]),
    label = (id, k, s) => $(id).replaceChildren(icon(k), s),
    show = (id, on) => ($(id).hidden = !on),
    txt = (id, s) => {
      const node = $(id)
      if (node.textContent !== s) node.textContent = s
    }
  for (const i of document.querySelectorAll('i')) i.replaceWith(icon(i.dataset.i))
  const C = $('view'),
    vec = (...a) => new T.Vector3(...a),
    pi = Math.PI,
    clamp = (x, a, b) => Math.max(a, Math.min(b, x)),
    mix = (a, b, u) => a + (b - a) * u,
    delta = (a, b) => Math.atan2(Math.sin(b - a), Math.cos(b - a)),
    copy = structuredClone
  const escapeText = (s) =>
    String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  const fmt = (n) => Math.max(0, n).toFixed(1) + 's',
    id = () => crypto.randomUUID(),
    palette = [
      '#77e6c9',
      '#ffbb75',
      '#9abfff',
      '#e7abff',
      '#e1e984',
      '#ff9ca5',
      '#a4edff',
      '#fac3e3',
    ]
  const color = (i) =>
      i >= cast().length
        ? lanes()[i]?.id === 'pot'
          ? '#bde291'
          : '#ff9e77'
        : palette[stageData().actors[i].style % palette.length],
    method = { free: '自由拍', follow: '跟拍', path: 'A 到 B' }
  let world,
    data,
    mode = 'act',
    t = 0,
    running = false,
    dirty = true,
    white = false,
    toast,
    placing = false,
    choice = '',
    scout = null,
    actor = -1,
    eye = 'top',
    az = 0,
    tilt = 0.24,
    zoom = 1,
    top,
    live = null,
    goal = null,
    queue = [],
    actRec = null,
    record = null,
    pause = false,
    gesture = null,
    fly = null,
    pick = null,
    collapsed = false,
    shot,
    opened = null,
    clip = -1,
    material = null,
    lo = 0,
    hi = 10,
    sequence = false,
    job = null,
    last = 0,
    thumb = false,
    history = [],
    mapScale = 1,
    markDrag = null
  const keys = new Set(),
    axis = (a, b) => Number(keys.has(a)) - Number(keys.has(b)),
    busy = () => !!(record || actRec || job || cutting || dub || session || countdown),
    cast = () => stageData().actors,
    people = (at) => cast().map((a) => sampleTrack(a, at))
  const source = () =>
    cutting
      ? cutting.active
      : mode === 'edit'
        ? clip >= 0
          ? data.clips[clip].shot
          : material
        : shot
  const current = () => (!cutting && mode === 'edit' && clip >= 0 ? data.clips[clip] : null)
  const bounds = () =>
    !dub && mode === 'edit' && !current() && source()
      ? [Math.min(0, source().a), Math.max(source().b, t, 0.1)]
      : dub && current()
        ? [dub.left, dub.right + (dub.phase === 'review' && !dub.alt ? dub.delta : 0)]
        : current()
          ? [current().a, current().b]
          : [0, data.duration]
  const spanOf = (k) => (k.b - k.a) / (k.rate || 1)
  const sum = () => data.clips.reduce((s, k) => s + spanOf(k), 0)
  function note(s) {
    clearTimeout(toast)
    txt('notice', s)
    show('notice', 1)
    toast = setTimeout(() => show('notice', 0), 2050)
  }
  function save() {
    if (dub || session || tuning) return
    data.white = white
    if (mode !== 'edit' && shot && !session && !record && !job)
      data.draft = { shot: copy(shot), opened, t }
    const used = new Set([...data.shots, ...data.clips.map((k) => k.shot)].map((s) => s.take))
    for (const k of Object.keys(data.takes || {})) if (!used.has(k)) delete data.takes[k]
    const v = returnState
    const persisted =
      v && (inReview() || mode === 'edit')
        ? {
            ...data,
            ...v.scene,
            white: v.white,
            duration: v.duration,
            draft: { shot: v.shot, t: v.t, opened: v.opened },
          }
        : data
    host.save(persisted)
  }
  function remember() {
    history.push(
      copy({
        data,
        focused,
        shot,
        opened,
        mode,
        clip,
        t,
        actor,
        lo,
        hi,
        replaceMode,
        mid: material?.id,
      }),
    )
    if (mode === 'act') data.refresh = true
    if (history.length > 24) history.shift()
    $('undo').disabled = false
  }
  function resetTop() {
    const r = 16.5 * Math.cos(1.01)
    top = {
      x: host.cx,
      y: groundY(host.cx, host.cz) + 0.54 + 16.5 * Math.sin(1.01),
      z: host.cz + r,
      yaw: 0,
      pitch: -1.01,
      f: 27,
    }
    eye = 'top'
    zoom = 1
  }
  function stop() {
    clearTargetHover()
    scout = null
    pen = false
    stroke = null
    mapDrag = null
    noTrial()
    if (thumb && current()) {
      current().cover = capture(source(), t)
      save()
    }
    thumb = false
    clearTimeout(zoomTimer)
    zoomTimer = null
    clearTimeout(toast)
    show('notice', false)
    keys.clear()
    running = sequence = false
    goal = fly = gesture = pick = markDrag = null
    choice = ''
    placing = false
    queue = []
    pause = false
    dirty = true
  }
  function load(d) {
    const initial = !data
    mountView = false
    parked = null
    returnState = null
    stop()
    if (initial) simple = true
    watching = false
    dataTag = ''
    editing = null
    lastSelection = -1
    group = 0
    canResume = false
    data = d
    mode = 'act'
    actor = clip = -1
    selectedSubject = ''
    shot = material = opened = null
    t = 0
    history = []
    resetTop()
    data.takes ??= {}
    data.rigs ??= []
    focused = null
    white = !!data.white
    world.clay(white)
    mode = 'film'
    collapsed = true
    shot = wideShot()
    if (d.draft) {
      restoreDraft()
      watching = !!opened && matchesSaved()
    }
    if (data.roam && !watching) {
      shot = data.roam
      delete data.roam
      opened = null
    }
    if (!initial) {
      simple = true
      collapsed = true
    }
    filterId = ''
    filterSig = null
    world.castFor(cast(), white)
    ui()
  }
  function newScene() {
    load({
      version: 1,
      id: id(),
      actors: [],
      prop: newProp(),
      plant: newProp(true),
      minimum: 0,
      holder: '',
      shots: [],
      clips: [],
      duration: 5,
      serial: 0,
      takes: {},
      white: host.white,
    })
  }
  $('undo').onclick = () => {
    if (!history.length || busy()) return
    if (history.at(-1).retouched) return undoRetouch(history.pop().retouched)
    live = null
    stop()
    const h = history.pop()
    watching = false
    dataTag = ''
    data = h.data
    focused = h.focused
    shot = h.shot
    opened = h.opened
    mode = h.mode
    t = h.t
    clip = h.clip
    actor = h.actor
    resetTop()
    world.castFor(cast(), white)
    lo = h.lo
    hi = h.hi
    replaceMode = h.replaceMode
    material = data.shots.find((s) => s.id === h.mid) || data.shots[0]
    if (mode === 'edit') revealFeed(source())
    save()
    ui()
    note('已撤销')
  }
  function ask(q, info, yes) {
    txt('question', q)
    txt('info', info)
    $('yes').onclick = () => {
      $('ask').close()
      yes()
    }
    $('ask').showModal()
  }
  $('no').onclick = () => $('ask').close()
  $('clay').onclick = () => {
    white = !white
    world.clay(white)
    castTag = ''
    if (mode === 'edit' && current()) {
      remember()
      current().shot.wash = white
      save()
    }
    ui()
  }
  function samplePerformance(take, time) {
    if (!take) return null
    const a = take.frames
    let l = 0,
      r = a.length - 1
    if (time < a[0].t) return { ...a[0], speed: 0 }
    if (time === a[0].t) return a[0]
    if (time >= take.duration) return a[r]
    while (r - l > 1) {
      let i = (l + r) >> 1
      if (a[i].t <= time) l = i
      else r = i
    }
    const f = a[l],
      g = a[r],
      u = clamp((time - f.t) / (g.t - f.t || 1), 0, 1)
    return {
      x: mix(f.x, g.x, u),
      y: mix(f.y || 0, g.y || 0, u),
      z: mix(f.z, g.z, u),
      a: f.a + delta(f.a, g.a) * u,
      speed: mix(f.speed, g.speed, u),
      stride: mix(f.stride, g.stride, u),
    }
  }
  function sampleTrack(a, time) {
    if (live && showLive && a === who() && Math.abs(time - t) < 0.0001) return actorPose(live)
    if (!a) return null
    const f = actorPose(samplePerformance(a, time))
    if (time <= a.duration) return f
    return { ...f, speed: Math.max(0, f.speed - 11 * (time - a.duration)) }
  }
  function waveTime(track, time) {
    const at = track?.waves?.findLast((v) => v <= time)
    return at === undefined ? -10 : time - at
  }
  const canWalk = (x, z) => host.canWalk(x, z)
  function aimed(p, t, f = 26) {
    let d = t.clone().sub(p)
    return { p, yaw: Math.atan2(-d.x, -d.z), pitch: Math.atan2(d.y, Math.hypot(d.x, d.z)), f }
  }
  function camera(o) {
    let c = world.cam
    c.position.copy(o.p)
    c.rotation.set(o.pitch, o.yaw, 0, 'YXZ')
    c.setFocalLength(o.f)
    // Shift the optical centre in frame fractions. This leaves the camera position
    // and horizon intact, even when looking almost vertically down at the subject.
    if (o.ax || o.ay) c.setViewOffset(16, 9, -16 * (o.ax || 0), -9 * (o.ay || 0), 16, 9)
    else if (c.view?.enabled) c.clearViewOffset()
    c.updateMatrixWorld(true)
  }
  function actView() {
    if (eye === 'top' || actor < 0) return { ...top, p: vec(top.x, top.y, top.z) }
    const p = live ? actorPose(live) : sampleTrack(who(), t)
    if (eye === 'first')
      return { p: vec(p.x, 1.57 + p.lift, p.z), yaw: az, pitch: -tilt, f: 21 * zoom }
    const focus = vec(p.x, 1.1 + p.lift, p.z),
      r = 4.1 * Math.cos(tilt)
    return {
      ...aimed(
        vec(
          p.x + r * Math.sin(az),
          Math.max(0.15, 1.1 + p.lift + 4.1 * Math.sin(tilt)),
          p.z + r * Math.cos(az),
        ),
        focus,
        24 * zoom,
      ),
      focus,
    }
  }
  function selectActor(i) {
    if (busy()) return
    if (i >= cast().length) personAt(i).enabled = true
    settle()
    stop()
    actor = i
    t = 0
    live = null
    if (i >= 0) {
      if (isProp()) eye = 'top'
      prepareActor(who())
      az = who().frames[0].a - pi
      selectedSubject = who().id
      collapsed = false
    } else eye = 'top'
    ui()
  }
  $('overview').onclick = () => {
    selectActor(-1)
    resetTop()
    ui()
  }
  $('person').onclick = () => {
    const on = !placing
    selectActor(-1)
    placing = on
    ui()
  }
  function valid(p, i = -1) {
    return (
      p &&
      canWalk(p.x, p.z) &&
      cast().every((a, j) => i === j || Math.hypot(p.x - a.frames[0].x, p.z - a.frames[0].z) > 0.62)
    )
  }
  function place(p) {
    if (!valid(p)) return note('请放在场地里的空地上')
    remember()
    let n = 0
    while (cast().some((a) => a.style === n)) n++
    const a = {
      name: '甲乙丙丁戊己庚辛壬癸'[n] || String(n + 1),
      id: id(),
      style: n,
      duration: 0,
      waves: [],
      frames: [{ t: 0, x: p.x, z: p.z, a: n % 2 ? -pi / 2 : pi / 2, speed: 0, stride: 0 }],
    }
    prepareActor(a)
    cast().push(a)
    world.castFor(cast(), white)
    save()
    selectActor(cast().length - 1)
  }
  $('removeActor').onclick = () =>
    ask('删除人物' + who().name + '？', '仅从当前表演删除，已存素材不受影响。', () => {
      settle()
      remember()
      const key = cast()[actor].id
      for (const s of new Set(
        [shot, data.draft?.shot, data.roam, ...data.rigs.map((r) => r.cam)].filter(Boolean),
      )) {
        if (
          [s.follow, s.look, s.hide].some(
            (k) => k === key || k === 'all' || (k === 'gift' && stageData().holder === key),
          )
        )
          freeze(s)
      }
      if (stageData().holder === key) stageData().holder = ''
      cast().splice(actor, 1)
      actor = -1
      world.castFor(cast(), white)
      recalc()
      save()
      selectActor(-1)
    })
  for (const b of $('eyes').children)
    b.onclick = () => {
      if (b.dataset.eye === 'top') resetTop()
      eye = b.dataset.eye
      tilt = eye === 'first' ? 0 : 0.24
      zoom = 1
      ui()
    }
  function settle() {
    if (!live || actRec || actor < 0 || session) return
    const a = who()
    if (!a.duration && !trial && !a.explicit) {
      const p = a.keys[0]
      if (spatial(p, live) > 0.001 || Math.abs(delta(p.yaw, live.a)) > 0.01 || live.y !== p.y) {
        remember()
        a.keys = [pathKey(live, 0)]
        bake(a)
        save()
      }
      live = null
    } else trial = true
    goal = null
    queue = []
    dirty = true
  }
  function ready() {
    if (session && performer() && !actRec && !pause) takeControl()
    if (actor < 0 || pause) return
    if (!live) {
      running = false
      live = { ...sampleTrack(who(), t) }
      trial = !!who().duration || !!who().explicit || t > 0.01
      ui()
    }
  }
  function walkTo(p, append) {
    if (actor < 0) return note('先点选人物或礼盒')
    if (!p || pause) return
    const v = append && goal ? queue.at(-1) || goal : live || sampleTrack(who(), t)
    const through = isProp() ? [p] : navigate(v, p)
    if (!through.length) return note('请选择可通行的地面')
    ready()
    keys.clear()
    if (append && goal) queue.push(...through)
    else {
      goal = through.shift()
      queue = through
    }
  }
  function startAct() {
    const a = who(),
      start = t >= a.duration - 0.04 ? 0 : t
    const frame = { ...sampleTrack(a, start) }
    stop()
    t = start
    live = frame
    actRec = { start, frames: [{ ...live, t }], waves: a.waves.filter((q) => q < t) }
    ui()
  }
  function finishAct(discard = false) {
    const a = who(),
      r = actRec
    if (!discard) {
      remember()
      const end = Math.max(t, r.start + 0.1)
      if (r.frames.at(-1).t >= end - 0.005) r.frames.pop()
      r.frames.push({ ...live, t: end, speed: 0 })
      const all = r.frames.map((v) => pathKey(v, v.t))
      const old = a.keys.filter((k) => k.t < r.start - 0.025)
      a.keys = [...old, ...simplify(all)]
      a.waves = r.waves
      a.manual = true
      a.soft = true
      if (!bake(a)) {
        a.keys = old.concat(all)
        a.soft = false
        bake(a)
      }
    }
    actRec = live = null
    stop()
    t = 0
    recalc()
    save()
    ui()
    if (!discard) note(a.name + ' · 已录制 ' + fmt(a.duration) + ' · 可拖动路径点')
  }
  function walk(dt) {
    const p = live,
      rate = keys.has('shift') ? 2.7 : 1.5,
      a = eye === 'top' ? top.yaw : az
    const x = axis('d', 'a'),
      z = axis('s', 'w'),
      y = axis('e', 'q')
    if (x || z) {
      goal = null
      queue = []
    }
    let dx = goal ? goal.x - p.x : x * Math.cos(a) + z * Math.sin(a),
      dz = goal ? goal.z - p.z : z * Math.cos(a) - x * Math.sin(a)
    const len = Math.hypot(dx, dz),
      d = Math.min(dt * rate, len),
      ox = p.x,
      oz = p.z
    const others = people(t),
      ok = (u, w) =>
        isProp() ||
        (travel(p, { x: u, z: w }) &&
          others.every(
            (q, i) =>
              i === actor ||
              Math.hypot(u - q.x, w - q.z) >= Math.min(0.6, Math.hypot(p.x - q.x, p.z - q.z)),
          ))
    const u = p.x + (d * dx) / (len || 1),
      w = p.z + (d * dz) / (len || 1)
    if (ok(u, p.z)) p.x = u
    if (ok(p.x, w)) p.z = w
    if (y) {
      p.y = clamp((p.y || 0) + y * dt * 2, 0, 80)
      height(p.y)
    }
    const dist = Math.hypot(ox - p.x, oz - p.z)
    if (dist > 0.0001) p.a += clamp(delta(p.a, Math.atan2(p.x - ox, p.z - oz)), -dt * 7, dt * 7)
    if (goal && (len <= d || dist < 0.0001)) goal = queue.shift() || null
    p.speed += clamp(dist / (dt || 1) - p.speed, -dt * 10, dt * 10)
    p.stride += dist
    dirty = true
    if (!actRec) {
      if (!goal && !x && !z && !y && !trial) {
        settle()
        ui()
      }
      return
    }
    t += dt
    if (t - actRec.frames.at(-1).t > 0.028) actRec.frames.push({ ...p, t })
  }
  $('selectGift').onclick = () => {
    if (busy()) return
    if (stageData().holder) {
      remember()
      const v = target('gift', t)
      stageData().holder = ''
      if (!stageData().prop.duration) {
        stageData().prop.keys = [pathKey({ x: v.x, y: v.y - groundY(v.x, v.z), z: v.z }, 0)]
        bake(stageData().prop)
      }
      save()
    }
    selectActor(cast().length)
    eye = 'top'
    ui()
  }
  $('holder').onchange = (e) => {
    stop()
    remember()
    if (isProp()) actor = -1
    stageData().holder = e.target.value
    e.target.blur()
    recalc()
    save()
    ui()
  }
  function giftPosition(at, preview = false) {
    const p =
      preview && who() === stageData().prop && live ? live : sampleTrack(stageData().prop, at)
    return vec(p.x, groundY(p.x, p.z) + p.y, p.z)
  }

  $('wave').onclick = () => {
    if (actRec && !pause) actRec.waves.push(t)
  }
  $('face').onclick = () => {
    if (pause) return
    ready()
    const p = live,
      d = (q) => Math.hypot(p.x - q.x, p.z - q.z),
      q = people(t)
        .filter((_, i) => i !== actor)
        .sort((u, v) => d(u) - d(v))[0]
    if (q) {
      p.a = Math.atan2(q.x - p.x, q.z - p.z)
      goal = null
      queue = []
      settle()
    }
  }
  const props = { gift: ['礼盒'], pot: ['盆栽'] }
  let box, plant
  function plantPosition(at, preview = false) {
    const p =
      preview && who() === stageData().plant && live ? live : sampleTrack(stageData().plant, at)
    return vec(p.x, p.y + groundY(p.x, p.z), p.z)
  }
  function makeBox() {
    plant = new T.Group()
    const potBody = new T.Mesh(
      new T.CylinderGeometry(0.3, 0.205, 0.56, 16),
      new T.MeshStandardMaterial({ color: 0xc67247 }),
    )
    potBody.position.y = 0.28
    plant.add(potBody)
    const rim = new T.Mesh(
      new T.CylinderGeometry(0.32, 0.32, 0.085, 16),
      new T.MeshStandardMaterial({ color: 0xe19a63 }),
    )
    rim.position.y = 0.53
    plant.add(rim)
    for (let i = 0; i < 17; i++) {
      const a = i * 2.4,
        n = new T.Mesh(
          new T.IcosahedronGeometry(1, 0),
          new T.MeshStandardMaterial({ color: [0x497049, 0x7a964d, 0x568256][i % 3] }),
        )
      n.scale.set(0.064, 0.22 + 0.05 * (i % 4), 0.094)
      n.position.set(0.17 * Math.sin(a), 0.77 + 0.035 * (i % 3), 0.17 * Math.cos(a))
      n.rotation.set(Math.cos(a) * 0.77, 0, -Math.sin(a) * 0.77)
      plant.add(n)
    }
    world.scene.add(plant)
    box = new T.Group()
    for (const [w, h, d, y, c] of [
      [0.45, 0.36, 0.38, 0, 0xc44534],
      [0.47, 0.065, 0.4, 0.15, 0xe56346],
      [0.072, 0.38, 0.408, 0, 0xffd573],
      [0.477, 0.38, 0.066, 0, 0xffd573],
    ]) {
      const m = new T.Mesh(new T.BoxGeometry(w, h, d), new T.MeshStandardMaterial({ color: c }))
      m.position.y = y
      box.add(m)
    }
    for (const sign of [-1, 1]) {
      const loop = new T.Mesh(
        new T.TorusGeometry(0.067, 0.015, 6, 18),
        new T.MeshStandardMaterial({ color: 0xffd573 }),
      )
      loop.scale.y = 0.58
      loop.rotation.z = sign * 0.44
      loop.position.set(sign * 0.06, 0.224, 0)
      box.add(loop)
    }
    world.scene.add(box)
  }
  const holderIndex = () => cast().findIndex((a) => a.id === stageData().holder)
  function giftAt(p) {
    return vec(p.x + 0.41 * Math.sin(p.a), 1.035 + (p.lift || 0), p.z + 0.41 * Math.cos(p.a))
  }
  function target(k, at) {
    if (!k) return null
    if (k.startsWith('#')) return host.resolve(k)
    if (k.startsWith('@')) return vec(...k.slice(1).split(',').map(Number))
    if (k === 'pot') return plantPosition(at).add(vec(0, 0.66, 0))
    if (k === 'gift')
      return holderIndex() >= 0 ? giftAt(sampleTrack(cast()[holderIndex()], at)) : giftPosition(at)
    if (props[k]) return vec(...props[k].slice(1))
    if (k === 'all') {
      const q = vec()
      for (const p of people(at)) q.add(vec(p.x, 1.2 + p.lift, p.z))
      return q.divideScalar(cast().length || 1)
    }
    const p = sampleTrack(
      cast().find((a) => a.id === k),
      at,
    )
    return p ? vec(p.x, 1.39 + p.lift, p.z) : null
  }
  const fields = ['x', 'y', 'z', 'yaw', 'pitch', 'f', 'ax', 'ay'],
    ease = (u) => u * u * (3 - 2 * u),
    flat = (o) => ({ x: o.p.x, y: o.p.y, z: o.p.z, yaw: o.yaw, pitch: o.pitch, f: o.f })
  function blend(a, b, u) {
    const r = {}
    for (const k of fields)
      r[k] = (a[k] ?? 0) + (k === 'yaw' ? delta(a[k], b[k]) : (b[k] ?? 0) - (a[k] ?? 0)) * u
    return r
  }
  function baseAt(s, at) {
    const kk = s.keys
    if (kk.length === 1 || at <= kk[0].t) return { ax: 0, ay: 0, ...kk[0] }
    if (at >= kk.at(-1).t) return { ax: 0, ay: 0, ...kk.at(-1) }
    const i = kk.findIndex((k) => k.t >= at),
      a = kk[i - 1],
      b = kk[i],
      u = (at - a.t) / (b.t - a.t)
    if (s.soft && a.shape) {
      if (a.shape.linear) return blend(a, b, u)
      const q = {}
      for (const k of fields) {
        const diff = k === 'yaw' ? delta(a[k], b[k]) : (b[k] ?? 0) - (a[k] ?? 0),
          [m, n] = a.shape[k] || [0, 0]
        const slopes = a.shape.absolute?.[k]
        const start = a[k] ?? 0,
          end = start + diff
        q[k] = bezierCoordinate(
          start,
          start + (slopes ? slopes[0] : diff * m) / 3,
          end - (slopes ? slopes[1] : diff * n) / 3,
          end,
          u,
        )
      }
      return q
    }
    if (!s.soft || kk.length === 2) return blend(a, b, s.soft ? ease(u) : u)
    const l = kk[i - 2] || a,
      r = kk[i + 1] || b,
      out = {}
    for (const k of fields) {
      const diff = (x, y) => (k === 'yaw' ? delta(x[k], y[k]) : (y[k] ?? 0) - (x[k] ?? 0)),
        d = diff(a, b)
      const slope = (v, w) => (v * w <= 0 ? 0 : (2 * v * w) / (v + w))
      const m = l === a ? 0 : slope((diff(l, a) * (b.t - a.t)) / (a.t - l.t), d)
      const n = r === b ? 0 : slope((diff(b, r) * (b.t - a.t)) / (r.t - b.t), d)
      const start = a[k] ?? 0,
        end = start + d
      out[k] = bezierCoordinate(start, start + m / 3, end - n / 3, end, u)
    }
    return out
  }
  function heading(s, at) {
    const a = linked(s)
    return s.local && a ? sampleTrack(a, at)?.a || 0 : 0
  }
  function relative(s, v, at, center = false) {
    const anchor = target(s.follow, at),
      gaze = target(s.look, at),
      p = vec(v.x, v.y, v.z),
      rot = heading(s, at)
    const look = gaze ? aimed(p, gaze) : null
    if (anchor) p.sub(anchor)
    else p.y -= groundY(p.x, p.z)
    p.applyAxisAngle(vec(0, 1, 0), -rot - (s.orbit ? orbit(s, at) : 0))
    return {
      x: p.x,
      y: p.y,
      z: p.z,
      yaw: look ? (center ? 0 : delta(look.yaw, v.yaw)) : v.yaw - rot,
      pitch: look ? (center ? 0 : v.pitch - look.pitch) : v.pitch,
      f: v.f,
      ax: center ? 0 : (v.ax ?? 0),
      ay: center ? 0 : (v.ay ?? 0),
      t: at,
    }
  }
  function orbit(s, at) {
    if (s.turns?.length) {
      const turns = s.turns,
        i = turns.findIndex((v) => v.t >= at)
      if (i === -1) return turns.at(-1).angle
      if (!i) return turns[0].angle
      const a = turns[i - 1],
        b = turns[i]
      return mix(a.angle, b.angle, (at - a.t) / (b.t - a.t))
    }
    return pi * 2 * clamp((at - s.a) / (s.b - s.a || 1), 0, 1)
  }
  function resolve(s, at, base = baseAt(s, at)) {
    const anchor = target(s.follow, at),
      gaze = target(s.look, at),
      p = vec(base.x, base.y, base.z),
      rot = heading(s, at)
    p.applyAxisAngle(vec(0, 1, 0), rot + (s.orbit ? orbit(s, at) : 0))
    if (anchor) p.add(anchor)
    else p.y += groundY(p.x, p.z)
    p.y = clamp(p.y, 0.1, 180)
    const dir = gaze ? aimed(p, gaze) : { yaw: rot, pitch: 0 }
    return {
      x: p.x,
      y: p.y,
      z: p.z,
      yaw: gaze ? dir.yaw : base.yaw + rot,
      pitch: gaze ? dir.pitch : clamp(base.pitch, -1.562, 1.562),
      f: clamp(base.f, 8, 150),
      ax: clamp(base.ax ?? 0, -0.48, 0.48),
      ay: clamp(base.ay ?? 0, -0.48, 0.48),
    }
  }
  function fresh(v, hide = null) {
    return {
      mode: 'free',
      keys: [{ ax: 0, ay: 0, ...v, y: v.y - groundY(v.x, v.z), t: 0 }],
      a: 0,
      b: data.duration,
      follow: '',
      look: '',
      soft: true,
      hide,
    }
  }
  function bindTarget(s, which, k, trim = false) {
    if (s[which] === k) return
    const old = { ...s }
    s[which] = k
    if (which === 'follow') {
      s.local = false
      s.orbit = false
      s.rig = ''
      s.hide = null
      s.mode = k ? 'follow' : 'free'
      s.fit = !!k && s.keys.length === 1
    }
    const change = (v) => {
      const at = trim || which === 'follow' || s.keys.length === 1 ? t : v.t
      const pt = resolve(old, at, v)
      const w = relative(s, pt, at, which === 'look' && !!k)
      return which === 'look'
        ? { ...v, yaw: w.yaw, pitch: w.pitch, ax: w.ax, ay: w.ay }
        : { ...v, ...w, t: v.t }
    }
    s.keys = s.keys.map(change)
    if (s.raw) s.raw = s.raw.map(change)
    if (which === 'look' && k === s.hide) s.hide = null
    if (trim) s.fit = false
    else syncLength(s)
  }
  function setTarget(which, k) {
    if (busy()) return
    if (fly) flyStep(2)
    stop()
    remember()
    const lens = chosen()
    lens.configured = true
    bindTarget(lens, which, k)
    recalc()
    ui()
  }
  function preset(k) {
    if (busy()) return
    stop()
    remember()
    const s = chosen(),
      old = baseAt(s, t),
      key =
        pointPreset ||
        s.follow ||
        [...cast(), stageData().prop, stageData().plant].find((q) => q.id === selectedSubject)
          ?.id ||
        cast()[0]?.id
    if (!key) {
      beginPick('rig', k)
      return
    }
    const person = cast().find((a) => a.id === key),
      d = key === 'gift' ? 2.6 : 4.3
    const pos = {
      first: [0, 0.18, 0],
      shoulder: [0.58, 0.24, -1.18],
      back: [0, 0.7, -d],
      front: [0, 0.7, d],
      side: [d, 0.5, 0],
      orbit: [0, 0.7, -d],
      sky: [0, 9, 1.6],
    }[k]
    const outside = s.look && s.look !== s.follow ? s.look : ''
    Object.assign(s, {
      local: !!person && k !== 'orbit' && k !== 'sky',
      orbit: k === 'orbit',
      follow: key,
      mode: 'follow',
      rig: k,
      hide: k === 'first' && person ? key : null,
      look: k === 'first' || k === 'shoulder' ? '' : outside || key,
    })
    const facing = k === 'first' || k === 'shoulder'
    for (const keyframe of s.keys) {
      keyframe.x += pos[0] - old.x
      keyframe.y += pos[1] - old.y
      keyframe.z += pos[2] - old.z
      keyframe.yaw += facing ? pi - old.yaw : -old.yaw
      keyframe.pitch += facing ? -0.08 - old.pitch : -old.pitch
      keyframe.f = clamp(keyframe.f + (facing ? 22 : 32) - old.f, 8, 150)
    }
    if (s.keys.length === 1 && s.fit !== false) s.fit = true
    syncLength(s)
    recalc()
    ui()
  }

  function freeze(s) {
    const keys = []
    for (let at = 0; at < data.duration; at += 1 / 15) {
      const v = resolve(s, at)
      keys.push({ ...v, y: v.y - groundY(v.x, v.z), t: at })
    }
    keys.push({ ...resolve(s, data.duration), t: data.duration })
    Object.assign(s, {
      keys,
      follow: '',
      look: '',
      orbit: false,
      hide: null,
      raw: null,
      soft: false,
    })
  }
  function put(s, p, at = t) {
    const k = { ...p, t: at }
    const i = s.keys.findIndex((n) => Math.abs(n.t - at) < 0.025)
    if (i >= 0) s.keys[i] = k
    else s.keys.push(k)
    s.keys.sort((a, b) => a.t - b.t)
  }
  const oneKey = (s) => s.keys.length === 1 && !s.hasA && !s.raw && !s.explicit && !current()
  function modify(p) {
    const s = source()
    if (record) {
      record.base = p
      record.guided = false
    } else if (oneKey(s)) s.keys[0] = { ...p, t: s.a }
    else {
      const first = !proposal
      proposal = p
      if (first) ui()
    }
    dirty = true
  }
  function beginChange() {
    if (record || job) return
    if (running || sequence) {
      running = false
      sequence = false
    }
    if (oneKey(source())) remember()
    dirty = true
  }
  function changed() {
    fly = null
    if (dub) {
      ui()
      return
    }
    if (mode === 'film' && !record && !proposal) save()
    if (current()) {
      if (thumb) current().cover = capture(source(), t)
      save()
    }
    thumb = false
    ui()
  }
  let canResume = false
  function restoreDraft() {
    canResume = false
    const d = data.draft
    shot = copy(d.shot)
    opened = d.opened
    t = clamp(d.t, 0, data.duration)
  }
  $('resume').onclick = () => {
    stop()
    remember()
    restoreDraft()
    ui()
  }
  function enter(page) {
    if (busy() || page === mode) return
    if (page === 'edit' && !data.shots.length && !data.clips.length)
      return note('先拍一段或保存当前画面')
    const returnToShelf = mode === 'edit' && page === 'film' && simple
    mountView = false
    parked = null
    watching = false
    dataTag = ''
    if (mode === 'act') {
      settle()
      if (actor >= 0) selectedSubject = who().id
      data.refresh = false
    }
    if (mode === 'edit')
      editing = {
        clip,
        lo,
        hi,
        t,
        replaceMode,
        opened,
        mid: material?.id,
        order: data.clips.map((c) => c.shot.id).join('/'),
      }
    if (mode === 'film') {
      if (fly) flyStep(2)
      data.draft = { shot: copy(shot), opened, t }
      save()
    }
    const prev =
      mode === 'act' ? flat(actView()) : source() ? resolve(source(), t) : flat(actView())
    const hide = mode === 'act' ? (eye === 'first' ? cast()[actor]?.id : null) : source()?.hide
    stop()
    if (page === 'film') {
      if ((mode === 'edit' || useDraft) && data.draft) {
        restoreDraft()
        recalc()
        t = shot.a
      } else {
        shot = fresh(prev, hide)
        opened = null
        canResume = !!data.draft
        if (mode === 'act' && actor >= 0 && eye !== 'top' && !isProp()) {
          const f = who().id
          shot.follow = f
          shot.mode = 'follow'
          shot.fit = true
          shot.local = eye === 'first'
          shot.rig = eye === 'first' ? 'first' : 'back'
          shot.look = eye === 'first' ? '' : f
          shot.keys = [relative(shot, prev, t)]
          syncLength(shot)
        }
      }
      collapsed = simple
    } else if (page === 'act') {
      resetTop()
      actor = -1
      live = null
      t = 0
    } else {
      if (!data.shots.length && !data.clips.length) {
        ui()
        return note('请先保存一个镜头')
      }
      folded = false
      replaceMode = !!data.clips.length
      if (data.clips.length) openClip(clamp(clip, 0, data.clips.length - 1), false)
      else selectMaterial(data.shots.find((s) => s.id === opened) || data.shots[0])
    }
    mode = page
    actor = mode === 'edit' ? -1 : actor
    if (mode !== 'edit') recalc()
    if (returnToShelf && opened && matchesSaved()) watching = true
    if (mode === 'edit') {
      const e = editing
      if (e && e.opened !== opened && data.shots.some((s) => s.id === opened))
        selectMaterial(data.shots.find((s) => s.id === opened))
      else if (
        e?.clip >= 0 &&
        data.clips[e.clip] &&
        e.order === data.clips.map((c) => c.shot.id).join('/')
      ) {
        openClip(e.clip, false)
        replaceMode = e.replaceMode
        t = clamp(e.t, lo, hi)
      } else if (e?.clip === -1 && e.opened === opened && data.shots.some((s) => s.id === e.mid)) {
        selectMaterial(data.shots.find((s) => s.id === e.mid))
        lo = e.lo
        hi = e.hi
        t = e.t
      }
      revealFeed(source())
    }
    ui()
  }
  $('act').onclick = () => enter('act')
  $('film').onclick = () => {
    if (busy()) return
    if (mode === 'film') {
      simple = true
      ui()
      return
    }
    useDraft = simple && eye === 'top' && !!data.draft
    enter('film')
    useDraft = false
  }
  $('edit').onclick = () => enter('edit')

  for (const b of $('presets').children) b.onclick = () => preset(b.dataset.shot)
  for (const k of ['follow', 'look']) {
    $(k).onchange = (e) => {
      setTarget(k, e.target.value)
      e.target.blur()
    }
    $('pick' + (k === 'look' ? 'Look' : 'Follow')).onclick = () => {
      stop()
      choice = k
      ui()
    }
  }
  $('reset').onclick = () => {
    stop()
    remember()
    resetTop()
    shot = fresh(flat(actView()))
    opened = null
    ui()
  }
  $('fresh').onclick = () => {
    stop()
    remember()
    shot = fresh(resolve(shot, t), shot.hide)
    opened = null
    t = 0
    ui()
  }
  function activeProps() {
    const { prop, plant, holder } = stageData()
    return [prop.enabled || holder ? 'gift' : null, plant.enabled ? 'pot' : null].filter(Boolean)
  }
  function options(el, k, title) {
    const entries = [
      ['', title],
      ...cast().map((a) => [a.id, '人物' + a.name]),
      ...(cast().length > 1 ? [['all', '全体演员']] : []),
      ...activeProps().map((key) => [key, props[key][0]]),
    ]
    if (k && !entries.some(([id]) => id === k)) entries.push([k, subjectName(k) || '场景选点'])
    el.replaceChildren(...entries.map(([v, n]) => new Option(n, v)))
    el.value = k || ''
  }
  function saveShot() {
    if (fly) flyStep(2)
    if (proposal) commitKey()
    stop()
    remember()
    const s = copy(shot)

    s.take = archive()
    s.id = id()
    s.name = '素材 ' + String(++data.serial).padStart(2, '0')
    s.image = capture(s, s.a)
    data.shots.unshift(s)
    opened = s.id
    shot = copy(s)
    data.draft = { shot: copy(s), opened, t }
    canResume = false
    watching = simple
    t = s.a
    dataTag = ''
    save()
    ui()
    note(s.name + ' 已收进素材库')
  }
  function openShot(s) {
    if (busy()) return
    stop()
    if (mode === 'edit') {
      if (current() && replaceMode) return changeView(s)
      return seeMaterial(s, s.a)
    } else {
      loadMaterial(s, false)
    }
    ui()
  }
  function removeShot(s) {
    ask('删除' + s.name + '？', '已经加入成片的片段会保留。', () => {
      stop()
      remember()
      data.shots = data.shots.filter((k) => k.id !== s.id)
      if (opened === s.id) {
        if (inReview() && returnState) goHome()
        else {
          opened = null
          watching = false
          shot = wideShot()
          t = 0
        }
      }
      if (data.draft?.opened === s.id) data.draft.opened = null
      if (mode === 'edit' && !current() && material?.id === s.id) {
        if (data.shots.length) selectMaterial(data.shots[0])
        else if (data.clips.length) openClip(clamp(clip, 0, data.clips.length - 1), false)
        else {
          mode = 'film'
          shot = copy(s)
        }
      }
      save()
      ui()
    })
  }
  function selectMaterial(s) {
    if (!s) return
    replaceMode = false
    clip = -1
    material = s
    lo = s.a
    hi = s.b
    t = lo
  }
  function openClip(i, refresh = true) {
    if (refresh) {
      if (busy()) return
      stop()
      replaceMode = true
    }
    clip = i
    lo = data.clips[i].a
    hi = data.clips[i].b
    t = lo
    if (refresh) {
      lastSelection = i
      revealFeed(source())
      ui()
    }
  }
  function editList(i) {
    stop()
    if (data.clips.length) openClip(clamp(i, 0, data.clips.length - 1), false)
    else if (data.shots.length) selectMaterial(data.shots[0])
    else {
      mode = 'film'
      shot = shot || fresh(flat(actView()))
      clip = -1
    }
    save()
    ui()
    if (current())
      $('reel')
        .querySelectorAll('button')
        [clip]?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }
  $('insert').onclick = () => {
    if (!material || current() || busy()) return
    stop()
    remember()
    const where = $('position').value,
      i = where === 'end' ? data.clips.length : +where
    data.clips.splice(i, 0, { a: lo, b: hi, shot: copy(material), cover: capture(material, lo) })
    $('position').value = 'end'
    const name = material.name
    save()
    ui()
    $('reel').querySelectorAll('button')[i]?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    note(name + ' 已加入第 ' + (i + 1) + ' 段 · 点下方片段可单独修改')
  }
  $('del').onclick = () => {
    remember()
    data.clips.splice(clip, 1)
    editList(clip)
  }
  $('copy').onclick = () => {
    remember()
    data.clips.splice(clip + 1, 0, copy(current()))
    editList(clip + 1)
  }
  function swap(i) {
    if (i < 0 || i >= data.clips.length || i === clip) return
    remember()
    const k = data.clips.splice(clip, 1)[0]
    data.clips.splice(i, 0, k)
    editList(i)
  }
  $('left').onclick = () => swap(clip - 1)
  $('right').onclick = () => swap(clip + 1)
  $('split').onclick = () => {
    const k = current()
    if (!k || t - k.a < 0.08 || k.b - t < 0.08) return note('请先点片段中间的时间位置')
    remember()
    const other = copy(k)
    other.a = t
    k.b = t
    other.cover = capture(other.shot, t)
    data.clips.splice(clip + 1, 0, other)
    editList(clip + 1)
  }
  function trim(a, b) {
    stop()
    const s = source()
    a = clamp(a, s.a, s.b - 0.1)
    b = clamp(b, a + 0.1, s.b)
    if (current()) {
      remember()
      if (a !== current().a) current().cover = capture(s, a)
      current().a = a
      current().b = b
      save()
    }
    lo = a
    hi = b
    t = clamp(t, a, b)
    ui()
  }
  $('tin').onchange = (e) => trim(Math.min(+e.target.value, hi - 0.1), hi)
  $('tout').onchange = (e) => trim(lo, +e.target.value)
  $('inHere').onclick = () => trim(Math.min(t, hi - 0.1), hi)
  $('outHere').onclick = () => trim(lo, t)
  $('all').onclick = () => trim(source().a, source().b)
  $('moviePlay').onclick = () => {
    if (!data.clips.length) return
    stop()
    openClip(0, false)
    replaceMode = true
    sequence = running = true
    ui()
  }
  function liveShot() {
    return mode === 'film' || (mode === 'edit' && current() && (!sequence || !running))
  }
  function range() {
    if (mode === 'act') return [0, data.duration]
    if (mode === 'edit') return [lo, hi]

    return [shot.a, shot.b]
  }
  function toggle() {
    if (dub) return dubToggle()
    if (onSet()) return playSet()
    if (cutting) {
      if (!cutting.waiting) running = !running
      ui()
      return
    }
    pen = false
    stroke = null
    if (!busy() && fly) flyStep(2)
    if (job || placing || choice) return
    if (actRec || record) {
      pause = !pause
      keys.clear()
      ui()
      return
    }
    settle()
    noTrial()
    if (running && sequence) replaceMode = true
    if (!running) {
      const [a, b] = range()
      if (t >= b - 0.001 || t < a) t = a
    }
    running = !running
    ui()
  }
  $('play').onclick = toggle
  $('back').onclick = () => {
    settle()
    stop()
    t = range()[0]
    ui()
  }
  function startRecord() {
    if (fly) flyStep(2)
    stop()
    if (t >= shot.b - 0.03) t = shot.a
    record = { start: t, base: baseAt(shot, t), samples: [], guided: shot.keys.length > 1 }
    log()
    ui()
  }
  function log() {
    const v = record.samples
    if (v.length && Math.abs(v.at(-1).t - t) < 0.0001) v.pop()
    v.push({ ...record.base, t })
  }
  function simplify(points) {
    const out = [points[0]]
    function visit(a, b) {
      let score = 1,
        index = 0
      for (let j = a + 1; j < b; j++) {
        const v = points[j],
          p = blend(points[a], points[b], (v.t - points[a].t) / (points[b].t - points[a].t))
        const r = Math.max(
          Math.hypot(v.x - p.x, v.y - p.y, v.z - p.z) / 0.055,
          Math.abs(delta(p.yaw, v.yaw)) / 0.017,
          Math.abs(v.pitch - p.pitch) / 0.017,
          Math.abs(v.f - p.f) / 0.55,
          Math.abs((v.ax || 0) - p.ax) * 500,
          Math.abs((v.ay || 0) - p.ay) * 500,
        )
        if (r > score) {
          score = r
          index = j
        }
      }
      if (index) {
        visit(a, index)
        visit(index, b)
      } else out.push(points[b])
    }
    visit(0, points.length - 1)
    return out
  }
  function finishRecord(discard = false) {
    if (!record) return
    log()
    const r = record
    record = null
    stop()
    if (!discard && t - r.start > 0.1) {
      remember()
      const earlier = simple ? [] : shot.keys.filter((k) => k.t < r.start - 0.025),
        points = earlier.concat(r.samples)
      Object.assign(shot, {
        a: points[0].t,
        b: t,
        fit: false,
        raw: points,
        keys: simplify(points),
        soft: true,
        explicit: true,
      })
      t = r.start
      opened = null
      recalc()
      saveShot()
      return
    }
    t = r.start
    ui()
  }
  $('record').onclick = () =>
    mode === 'act' ? (actRec ? finishAct() : startAct()) : record ? finishRecord() : startRecord()
  $('cancel').onclick = () => (actRec ? finishAct(true) : finishRecord(true))
  $('save').onclick = () =>
    mode === 'act' ? enter('film') : mode === 'edit' ? enter('film') : saveShot()
  $('cancelPick').onclick = () => {
    stop()
    ui()
  }
  function keyAt(s) {
    return s.keys.find((k) => Math.abs(t - k.t) < 0.025)
  }
  $('raw').onclick = () => {
    beginChange()
    const s = source()
    s.keys = simplify(s.raw)
    s.soft = false
    changed()
  }
  function viewPose() {
    if (tuning) return tunePose()
    const s = source()
    return resolve(s, t, record?.base || proposal || undefined)
  }
  // Screen right/forward, then convert the resulting translation into the rig's local axes.
  // Keep yaw and pitch offsets separate from position, including on an orbiting parent.
  function cameraShift(s, v, side, up, forward) {
    const distance = Math.hypot(side, forward) || 1
    const move = levelFlight(vec(), v.yaw, forward / distance, side / distance, 0).multiplyScalar(
      distance,
    )
    let dx = move.x,
      dz = move.z
    const aim = target(s.look, t)
    if (aim) {
      const x = v.x - aim.x,
        z = v.z - aim.z,
        r = Math.hypot(x, z)
      if (r > 1e-5) {
        // Integrate lateral travel around the subject. A single large mouse event and
        // many small events cover the same arc. Stop short of crossing the sight line.
        const radial = (dx * x + dz * z) / r,
          arc = (dx * z - dz * x) / r
        const next = Math.max(Math.min(r, 0.3), r + radial)
        const turn = arc * (Math.abs(next - r) < 1e-7 ? 1 / r : Math.log(next / r) / (next - r))
        const a = Math.cos(turn),
          b = Math.sin(turn)
        dx = ((x * a + z * b) * next) / r - x
        dz = ((z * a - x * b) * next) / r - z
      }
    }
    const angle = heading(s, t) + (s.orbit ? orbit(s, t) : 0)
    const cos = Math.cos(angle),
      sin = Math.sin(angle)
    return { x: cos * dx - sin * dz, y: up, z: sin * dx + cos * dz }
  }
  const boundCamera = (s) => !!(s.look || s.follow)
  const dragHint = (s) =>
    s.look ? '拖十字调构图 · 拖画面移动' : s.follow ? '左右拖动横移 · 上下拖动进退' : '拖动转向'
  function dragShift(s, v, dx, dy, vertical) {
    return cameraShift(s, v, dx * 12, vertical ? -dy * 12 : 0, vertical ? 0 : -dy * 12)
  }
  function shiftKeyPosition(p, d) {
    p.x += d.x
    p.z += d.z
    if (d.y) p.y = clamp(p.y + d.y, -60, 160)
  }
  function flyStep(dt) {
    if (inReview()) return
    if (!liveShot() || job || pause || scout) return
    const s = source(),
      x = axis('d', 'a'),
      z = axis('s', 'w'),
      y = axis('e', 'q')
    let p = { ...(record?.base || proposal || baseAt(s, t)) }
    if (x || y || z) {
      const d = (dt * (keys.has('shift') ? 8 : keys.has('alt') ? 1 : 3.4)) / Math.hypot(x, y, z)
      const rig = mode === 'film' && selectedRig()
      if (rig) {
        const cam = rig.cam
        shiftRig(rig, cameraShift(cam, resolve(cam, t), x * d, y * d, -z * d))
        return
      }
      shiftKeyPosition(p, cameraShift(s, viewPose(), x * d, y * d, -z * d))
      if (y) height(resolve(s, t, p).y)
      droneQueue = []
      fly = null
      modify(p)
    } else if (fly) {
      const v = fly
      v.u = Math.min(1, v.u + dt / (v.seconds || (record ? 1.45 : 0.56)))
      const w = relative(s, blend(v.a, v.b, ease(v.u)), t)
      p.x = w.x
      p.z = w.z
      modify(p)
      if (v.u >= 1) {
        changed()
        nextFly()
      }
    }
  }
  let meterTimer
  function height(y) {
    txt('meters', y.toFixed(1) + ' m')
    show('meters', true)
    clearTimeout(meterTimer)
    meterTimer = setTimeout(() => show('meters', false), 620)
  }
  function ray(e) {
    const b = C.getBoundingClientRect(),
      r = new T.Raycaster()
    if (scout) camera({ ...scout, p: vec(scout.x, scout.y, scout.z) })
    else if (mode === 'act') camera(actView())
    else if (source()) {
      const v = viewPose()
      camera({ ...v, p: vec(v.x, v.y, v.z) })
    }
    r.near = world.cam.near
    r.setFromCamera(
      { x: ((e.clientX - b.left) / b.width) * 2 - 1, y: 1 - (2 * (e.clientY - b.top)) / b.height },
      world.cam,
    )
    return r
  }
  function floor(e) {
    return planePoint(e)
  }
  function pointerDown(e, i) {
    if (scout) {
      if (!e.isPrimary) return
      C.setPointerCapture(e.pointerId)
      gesture = {
        x: e.clientX,
        y: e.clientY,
        button: e.button,
        vertical: e.button !== 0 || e.shiftKey,
        i,
      }
      return
    }
    if (tuning) return tuneDown(e)
    if (inReview() || countdown) return

    if (focused && !performer() && !busy()) focusRig(null)
    if (
      e.button === 0 &&
      performer() &&
      eye === 'top' &&
      !busy() &&
      !placing &&
      !pen &&
      !dub &&
      i == null
    ) {
      const r = C.getBoundingClientRect()
      const mark = markers.find(
        (m) => Math.hypot(e.clientX - r.left - m.x, e.clientY - r.top - m.y) < 16,
      )
      if (mark) {
        focusRig(mark.id)
        return
      }
    }
    if (dubPointer(e, false)) return
    if (job || pause || cutting) return
    if (startStroke(e, false) || (i == null && eye === 'top' && performer() && dragStart(e, false)))
      return
    C.setPointerCapture(e.pointerId)
    const g = {
      x: e.clientX,
      y: e.clientY,
      button: e.button,
      vertical: e.button !== 0 || e.shiftKey,
    }
    gesture = g
    if (mode !== 'act' || placing || eye !== 'top' || busy() || e.button !== 0) return
    if (i == null && plant.visible && ray(e).intersectObject(plant, true).length)
      i = cast().length + 1
    if (i == null && box.visible && !stageData().holder && ray(e).intersectObject(box, true).length)
      i = cast().length
    i ??= world.pickActor(ray(e), true)
    if (i == null) return
    const q = floor(e),
      p = sampleTrack(personAt(i), t)
    if (q) Object.assign(g, { i, dx: p.x - q.x, dz: p.z - q.z })
  }
  C.onpointerdown = (e) => pointerDown(e)
  C.oncontextmenu = (e) => e.preventDefault()
  const lookCamera = new T.PerspectiveCamera(50, 16 / 9),
    look = walkLook(),
    angles = new T.Euler(0, 0, 0, 'YXZ')
  function turnView(p, dx, dy) {
    lookCamera.filmGauge = 36
    lookCamera.setFocalLength(p.f)
    lookCamera.rotation.set(p.pitch, p.yaw, 0, 'YXZ')
    look.fromCamera(lookCamera)
    const fov = lookCamera.getEffectiveFOV()
    const speed = cameraNavigationSensitivity(C.clientHeight, C.clientHeight, fov)
    look.turn(dx * 3.1 * speed.azimuthRotateSpeed, dy * 3.1 * speed.polarRotateSpeed)
    angles.setFromQuaternion(look.rotation)
    p.yaw += delta(p.yaw, look.yaw)
    p.pitch = clamp(angles.x, -1.562, 1.562)
  }
  function steer(v, dx, dy, pan) {
    if (pan) {
      const offset = levelFlight(vec(), v.yaw, 0, dx, 0).multiplyScalar(12)
      v.x += offset.x
      v.z += offset.z
      v.y = clamp(v.y - dy * 12, 0.1, 180)
    } else turnView(v, dx, dy)
    dirty = true
  }
  function zoomFactor(e) {
    return Math.exp(-clamp(e.deltaY * (e.deltaMode === 1 ? 16 : 1), -220, 220) * 0.00165)
  }
  C.onpointermove = (e) => {
    if (scout) {
      const g = gesture
      if (!g) return highlightAt(e)
      const dx = e.clientX - g.x,
        dy = e.clientY - g.y
      if (!g.moved && Math.hypot(dx, dy) < 3) return
      clearTargetHover()
      g.moved = true
      steer(scout, dx / C.clientWidth, dy / C.clientHeight, g.vertical)
      g.x = e.clientX
      g.y = e.clientY
      return
    }
    if (tuning) return tuneMove(e)
    hoverDub(e, false)
    if (stroke) return ink(e)
    if (mapDrag) return dragMove(e)
    const g = gesture
    if (!g) return
    const dx = e.clientX - g.x,
      dy = e.clientY - g.y
    if (!g.moved && Math.hypot(dx, dy) < 3) return
    if (!g.moved && liveShot()) beginChange()
    g.moved = true
    g.x = e.clientX
    g.y = e.clientY
    if (g.i != null) {
      const q = floor(e)
      if (!q) return
      running = false
      pick = { x: q.x + g.dx, z: q.z + g.dz, i: g.i }
      pick.ok = pick.i >= cast().length || valid(pick, pick.i)
    } else if (mode === 'act') {
      if (eye === 'top') steer(top, dx / C.clientWidth, dy / C.clientHeight, g.vertical)
      else if (g.vertical) {
        top = flat(actView())
        eye = 'top'
        steer(top, dx / C.clientWidth, dy / C.clientHeight, true)
        ui()
      } else {
        const v = { yaw: az, pitch: -tilt, f: actView().f }
        turnView(v, dx / C.clientWidth, dy / C.clientHeight)
        az = v.yaw
        tilt = -v.pitch
      }
    } else if (liveShot()) {
      const p = { ...(record?.base || proposal || baseAt(source(), t)) }
      const s = source()
      if (boundCamera(s) || g.vertical) {
        fly = null
        droneQueue = []
        shiftKeyPosition(
          p,
          dragShift(s, resolve(s, t, p), dx / C.clientWidth, dy / C.clientHeight, g.vertical),
        )
        if (g.vertical) height(resolve(s, t, p).y)
      } else turnView(p, dx / C.clientWidth, dy / C.clientHeight)
      modify(p)
    }
    dirty = true
  }
  C.onpointerup = (e) => {
    if (scout) {
      const g = gesture
      gesture = null
      if (!g) return
      if (g.button !== 0 || g.moved || Math.hypot(e.clientX - g.x, e.clientY - g.y) >= 3)
        return highlightAt(e)
      if (tuning) return pickForShot(findHit(e)?.key)
      if (g.i != null) return applyPick(personAt(g.i).id)
      return chooseTarget(e)
    }
    if (tuning) {
      tuning.drag = null
      return
    }
    if (stroke) return endStroke()
    if (mapDrag) return endDrag()
    const g = gesture
    if (!g) return
    gesture = null
    if (g.i != null) {
      const dest = pick,
        origin = sampleTrack(personAt(g.i), t)
      pick = null
      selectActor(g.i)
      if (dest?.ok) {
        const a = who()
        remember()
        for (const k of a.keys) {
          k.x += dest.x - origin.x
          k.z += dest.z - origin.z
        }
        finishPath(a, 0)
      } else if (dest) note('请放在有效空地上')
      return
    }
    if (g.moved) {
      if (liveShot() && !record) changed()
      return
    }
    if (g.button !== 0) return
    if (placing) return place(floor(e))
    if (mode === 'act') {
      const i = world.pickActor(ray(e), true)
      if (i != null && !actRec && !session) return selectActor(i)
      walkTo(floor(e), e.shiftKey)
    } else {
      if (!busy() && simple && !choice) {
        const i = world.pickActor(ray(e), true)
        if (i != null) {
          enterFloor()
          selectActor(i)
          return
        }
      }
    }
  }
  C.onpointercancel = () => {
    clearTargetHover()
    pick = gesture = stroke = null
    if (mapDrag) endDrag()
    dirty = true
  }
  let zoomTimer
  $('stage').addEventListener(
    'wheel',
    (e) => {
      if (scout) {
        e.preventDefault()
        scout.f = clamp(scout.f * zoomFactor(e), 8, 150)
        clearTargetHover()
        highlightAt(e)
        dirty = true
        return
      }
      if (tuning) {
        e.preventDefault()
        return zoomTune(e)
      }
      if (dub) {
        if (dub.phase !== 'take') return
        startDubTime()
      }
      if (job || pause || inReview() || countdown) return
      e.preventDefault()
      if (stroke) return
      const factor = zoomFactor(e)
      if (mode === 'act') {
        if (eye === 'top') top.f = clamp(top.f * factor, 10, 150)
        else zoom = clamp(zoom * factor, 0.45, 5)
      } else if (liveShot()) {
        if (!zoomTimer) beginChange()
        const p = { ...(record?.base || proposal || baseAt(source(), t)) }
        p.f = clamp(p.f * factor, 8, 150)
        modify(p)
        clearTimeout(zoomTimer)
        zoomTimer = setTimeout(() => {
          zoomTimer = null
          if (current() && thumb) {
            current().cover = capture(source(), t)
            thumb = false
            save()
          }
          ui()
        }, 200)
      }
      dirty = true
    },
    { passive: false },
  )
  for (const field of document.querySelectorAll('input[type=number]'))
    field.onkeydown = (e) => {
      if (e.key === 'Enter') {
        e.preventDefault()
        field.blur()
      }
    }
  window.onkeydown = (e) => {
    if (scout && !e.metaKey && !e.ctrlKey && !document.querySelector('dialog[open]')) {
      const key = e.key.toLowerCase()
      if (['w', 'a', 's', 'd', 'q', 'e', 'shift', 'alt'].includes(key)) {
        e.preventDefault()
        keys.add(key)
        return
      }
      if (key !== 'escape') return
    }
    if (tuning) return tuneKeys(e)
    if (job || document.querySelector('dialog[open]') || /INPUT|SELECT/.test(e.target.tagName))
      return
    const k = e.key.toLowerCase()
    if (k === ' ') e.preventDefault()
    if (e.repeat) return
    if (mode !== 'edit' && !dub) {
      if (countdown) {
        if (k === 'escape') clearCountdown()
        return
      }
      if (k === 'p') {
        photo()
        return
      }
      if (k === 'r' && !inReview()) {
        shutter()
        return
      }
      if (k === 'escape' && session) {
        closeRun('drop')
        return
      }
      if (k === 'escape' && choice) {
        stop()
        ui()
        return
      }

      if (session && k === 'g' && performer() && actor >= 0 && !pause) takeControl()
      if (session && k === 'escape') return
    }
    if (inReview() && !e.metaKey && !e.ctrlKey) {
      if (k === ' ') toggle()
      return
    }
    if (e.metaKey || e.ctrlKey) {
      if (k === 'z') {
        e.preventDefault()
        $('undo').click()
      }
      return
    }
    if (dub) {
      if (k === 'escape') {
        leaveDub()
        return
      }
      if (k === ' ') {
        dubToggle()
        return
      }
      if (
        dub.phase !== 'take' ||
        !['w', 'a', 's', 'd', 'q', 'e', 'g', 'f', 'shift', 'alt'].includes(k)
      )
        return
      if (k !== 'shift' && k !== 'alt') startDubTime()
    }
    if (mode === 'edit' && !folded && /^[1-6]$/.test(k)) {
      const v = batch()[Number(k) - 1]
      if (v) monitorClick(v)
      return
    }
    if (cutting) {
      if (k === ' ') toggle()
      else if (k === 'enter') {
        e.preventDefault()
        finishCuts()
      }
      return
    }
    if (k === 'k' && !busy() && lane()) {
      commitKey()
      return
    }
    if (k === 'escape' && (proposal || trial || stroke || pen)) {
      pen = false
      stroke = null
      noTrial()
      ui()
      return
    }
    if (k === 'escape') {
      if (!busy()) {
        stop()
        if (mode === 'act') selectActor(-1)
        ui()
      }
      return
    }
    if (k === ' ') {
      toggle()
      return
    }
    if (k === 'r' && !$('record').hidden) {
      $('record').click()
      return
    }
    if (placing || choice || pause) return
    if (k === 'g' && actRec) $('wave').click()
    if (k === 'f' && !isProp() && actor >= 0 && mode === 'act' && cast().length > 1)
      $('face').click()
    if (
      (k === 'delete' || k === 'backspace') &&
      mode === 'act' &&
      actor >= 0 &&
      !isProp() &&
      !busy()
    )
      $('removeActor').click()
    if ('wasdqe'.includes(k)) {
      const rig = mode === 'film' && selectedRig()
      if (mode === 'act' && actor >= 0) ready()
      if (liveShot() && ![...keys].some((v) => 'wasdqe'.includes(v))) {
        if (rig) beginTrim(rig)
        else beginChange()
      }
    }
    keys.add(k)
  }
  window.onkeyup = (e) => {
    if (tuning || scout) {
      keys.delete(e.key.toLowerCase())
      return
    }
    const k = e.key.toLowerCase()
    if (keys.delete(k) && liveShot() && 'wasdqe'.includes(k) && !fly) {
      if (mode === 'film' && selectedRig()) {
        if (!session) save()
      } else if (!record) changed()
    }
  }
  window.onblur = () => {
    clearTargetHover()
    keys.clear()
    gesture = pick = null
    dirty = true
  }
  // A cut pass uses the performance clock. It is committed to the reel in one undoable step.
  let lastSelection = -1,
    editing = null,
    cutting = null,
    replaceMode = false,
    folded = false,
    group = 0,
    lastFeed = -1,
    feedIds = '',
    roll = null
  const covers = (s, a, b = a) => s.a <= a + 0.00001 && s.b >= b - 0.00001
  const allFeeds = () => data.shots
  const batch = () => allFeeds().slice(group * 6, group * 6 + 6)
  function revealFeed(s) {
    const i = allFeeds().findIndex((k) => k.id === s?.id)
    if (i >= 0) group = Math.floor(i / 6)
  }
  function seeMaterial(s, at = t) {
    const playing = running,
      [a, b] = [lo, hi],
      retain = !current() && material && (lo > material.a || hi < material.b) && covers(s, a, b)
    stop()
    replaceMode = false
    selectMaterial(s)
    if (retain) {
      lo = a
      hi = b
    }
    t = clamp(at, lo, hi)
    running = playing && t < hi
    ui()
  }
  function changeView(s) {
    if (!current() || !replaceMode) return seeMaterial(s)
    const k = current()
    if (!covers(s, k.a, k.b)) return note('该镜头没有覆盖整个片段，请选其他镜头或先裁剪')
    if (k.shot.id === s.id && k.shot.version === s.version) return note('当前片段已使用这个镜头')
    stop()
    remember()
    const pos = clamp(t, k.a, k.b)
    k.shot = copy(s)
    k.cover = capture(s, k.a)
    lo = k.a
    hi = k.b
    t = pos
    save()
    ui()
    note('已替换片段 ' + (clip + 1) + ' · 时间范围不变')
  }
  function monitorClick(s) {
    if (job) return
    if (cutting) {
      if (cutting.active.id === s.id || !covers(s, t, t + 0.04)) return
      const last = cutting.list.at(-1)
      if (t - cutting.since >= 0.08 || cutting.waiting) {
        cutting.list.push({ a: cutting.since, b: t, shot: cutting.active })
        cutting.since = t
      } else if (last && last.shot.id === s.id) {
        cutting.since = last.a
        cutting.list.pop()
      } else if (!covers(s, cutting.since)) return
      cutting.active = s
      if (cutting.waiting) {
        cutting.waiting = false
        running = true
      }
      ui()
      return
    }
    if (running) return seeMaterial(s)
    if (current() && replaceMode) changeView(s)
    else seeMaterial(s)
  }
  function startCuts() {
    if (!data.shots.length || cutting || job) return
    const s =
      data.shots.find((v) => v.id === source().id) ||
      data.shots.find((v) => covers(v, t)) ||
      data.shots[0]
    stop()
    folded = false
    revealFeed(s)
    const start = t >= s.b - 0.08 || t < s.a ? s.a : t
    cutting = { active: s, since: start, first: start, list: [], prior: t, waiting: false }
    t = start
    running = true
    ui()
  }
  function finishCuts(discard = false) {
    const session = cutting
    if (!session) return
    const end = t
    cutting = null
    stop()
    t = session.prior
    const cuts = session.list
    if (end - session.since >= 0.045) cuts.push({ a: session.since, b: end, shot: session.active })
    else if (cuts.length && covers(cuts.at(-1).shot, cuts.at(-1).a, end)) cuts.at(-1).b = end
    if (discard || !cuts.length) {
      ui()
      note(discard ? '本次切镜已放弃，原成片保留' : '时长太短，未加入成片')
      return
    }
    remember()
    const first = data.clips.length
    for (const k of cuts) data.clips.push({ ...k, shot: copy(k.shot), cover: capture(k.shot, k.a) })
    lastSelection = first
    replaceMode = true
    editList(first)
    revealFeed(source())
    ui()
    note('已追加 ' + cuts.length + ' 段 · 点片段换角度，拖分界线修正时间')
  }
  function runCuts(dt) {
    const end = cutting.active.b
    t = Math.min(t + dt, end)
    if (t >= end - 0.00001) {
      if (data.shots.some((s) => covers(s, t, t + 0.04))) {
        running = false
        cutting.waiting = true
        ui()
        note('此镜头到头了，点其他画面继续')
      } else finishCuts()
    }
  }
  $('startCuts').onclick = startCuts
  $('finishCuts').onclick = () => finishCuts()
  $('abort').onclick = () => finishCuts(true)
  $('selectRange').onclick = () => {
    if (cutting) return
    const s =
      data.shots.find((k) => k.id === source().id) ||
      data.shots.find((k) => covers(k, t)) ||
      data.shots[0]
    if (!s) return
    revealFeed(s)
    seeMaterial(s)
  }
  $('swapView').onclick = () => {
    if (!current()) return openClip(clamp(lastSelection, 0, data.clips.length - 1))
    stop()
    replaceMode = true
    ui()
  }
  $('fold').onclick = () => {
    folded = !folded
    ui()
  }
  $('earlier').onclick = () => {
    group--
    ui()
  }
  $('later').onclick = () => {
    group++
    ui()
  }
  function syncBoard() {
    const ed = mode === 'edit',
      on = !!cutting,
      has = !!data.shots.length
    show('desk', ed && has)
    show('abort', on)
    show('finishCuts', on)
    show('liveStrip', on)
    document.body.classList.toggle('cutting', on)
    show('combo', mode === 'film' && !!shot)
    if (mode === 'film') {
      const labels = []
      if (shot.keys.length > 1) labels.push(shot.keys.length + ' 个点')
      if (shot.follow) labels.push('跟 ' + subjectName(shot.follow))
      if (shot.look) labels.push('看 ' + subjectName(shot.look))
      if (shot.orbit) labels.push('环绕')
      txt('combo', labels.join(' · '))
      $('combo').title = labels.join(' · ')
    }
    show('resume', mode === 'film' && !!data.draft && !busy() && !!canResume)
    if (!ed) return
    const c = current(),
      repl = !on && !!c && replaceMode && !running
    show('library', has && folded && !on)
    show('trim', !on)
    show('join', !c)
    show('rollHint', data.clips.length > 1 && !on)
    show('insert', !c && !on)
    if (!c && !on) {
      const options = [
        new Option('追加到末尾', 'end'),
        ...data.clips.map(
          (_, i) => new Option(i === 0 ? '插到开头' : '第 ' + i + ' 段之后', String(i)),
        ),
      ]
      const old = $('position').value
      $('position').replaceChildren(...options)
      if (options.some((o) => o.value === old)) $('position').value = old
      show('position', !!data.clips.length)
    }
    $('moviePlay').disabled = on || !data.clips.length
    $('split').disabled = on || !c
    show('actions', !on)
    show('fold', !on)
    show('monitors', !folded || on)
    $('swapView').disabled = !c && (lastSelection < 0 || !data.clips.length)
    $('swapView').title = c ? '选择监视画面替换此段' : '点下方成片中的片段后换角度'
    $('swapView').classList.toggle('on', repl)
    $('selectRange').classList.toggle('on', !repl)
    txt('fold', folded ? '监视器' : '列表')
    txt(
      'instruction',
      on
        ? '点画面或按 1–6 切镜 · 空格暂停 · 完成后追加'
        : repl
          ? '点画面替换第 ' + (clip + 1) + ' 段，保留入点和出点'
          : running
            ? '点画面预览其他角度 · 不改动成片'
            : '点画面选素材 · 开始切镜后，点击才记录切换',
    )
    if (on) {
      show('export', false)
      show('navigator', false)
      show('reopen', false)
      show('keyTools', false)
      txt('clipName', '实时切镜')
      txt('scope', cutting.active.name)
      txt('badge', (running ? '正在切镜 · ' : '切镜暂停 · ') + cutting.active.name)
      $('badge').classList.add('live')
      txt(
        'hint',
        cutting.waiting
          ? '当前镜头已结束，请点其他监视画面继续'
          : '本次切镜暂存中 · 点完成后追加至成片',
      )
      label('play', running ? 'Pause' : 'Play', running ? '暂停' : '继续')
      $('play').disabled = cutting.waiting
      $('liveStrip').replaceChildren(
        ...[...cutting.list, { shot: cutting.active }].map((k) => {
          const el = document.createElement('span')
          el.textContent = k.shot.name.split(' ').pop()
          el.title = k.shot.name
          el.style.flexGrow = (k.b || t) - (k.a ?? cutting.since)
          return el
        }),
      )
    } else {
      $('play').disabled = false
      if (sequence && !running) label('play', 'Play', '继续成片')
      if (!sequence || !running)
        txt(
          'hint',
          c
            ? '点下方片段换角度 · 拖动画面只调此段'
            : '选择同一段表演的任意角度，设置入点和出点后加入成片',
        )
      else txt('hint', '成片按剪辑顺序播放，右侧同步显示原始表演时间')
    }
    const count = Math.max(1, Math.ceil(data.shots.length / 6))
    group = clamp(group, 0, count - 1)
    show('pages', count > 1 && !folded)
    txt('pageNum', group + 1 + ' / ' + count)
    $('earlier').disabled = !group
    $('later').disabled = group >= count - 1
    const list = batch(),
      sig = list.map((k) => k.id).join('/')
    if (sig !== feedIds) {
      feedIds = sig
      $('monitors').replaceChildren(
        ...list.map((s, i) => {
          const b = document.createElement('button')
          b.className = 'monitor'
          b.dataset.feed = i
          b.innerHTML =
            '<canvas width="224" height="126"></canvas><span><em>' +
            (i + 1) +
            '</em>' +
            escapeText(s.name) +
            '</span>'
          b.setAttribute('aria-label', s.name)
          b.title = s.name + ' · ' + method[s.mode] + ' · ' + fmt(s.a) + ' – ' + fmt(s.b)
          b.onclick = () => monitorClick(batch()[i])
          return b
        }),
      )
    }
    lastFeed = -1
  }
  function syncTimes() {
    if (mode !== 'edit') return
    const c = current(),
      s = source()
    txt('syncTime', '表演 ' + fmt(t))
    const prev = c ? data.clips.slice(0, clip).reduce((sum, k) => sum + spanOf(k), 0) : 0
    txt(
      'elapsed',
      cutting
        ? '本次 ' + fmt(t - cutting.first)
        : c
          ? '成片 ' + fmt(prev + (t - c.a) / (c.rate || 1))
          : '',
    )
    if (cutting) $('liveStrip').lastChild.style.flexGrow = t - cutting.since
    const list = batch()
    for (const [i, b] of [...$('monitors').children].entries()) {
      const v = list[i]
      if (!v) continue
      const short = !covers(v, t, cutting ? t + 0.04 : t),
        limit = !cutting && !running && replaceMode && c && !covers(v, c.a, c.b)
      b.classList.toggle('on', v.id === s.id)
      b.classList.toggle('off', short || !!limit)
      b.dataset.limit = limit ? '区间不足' : fmt(v.a) + ' – ' + fmt(v.b)
      b.disabled = !!(cutting && short)
    }
  }
  function renderFeeds() {
    if (dub || mode !== 'edit' || folded || job || !data.shots.length) return
    const now = performance.now()
    if (running && lastFeed >= 0 && now - lastFeed < 98) return
    lastFeed = now
    const r = world.renderer,
      w = 224,
      h = 126
    try {
      const list = batch()
      for (const [i, b] of [...$('monitors').children].entries()) {
        const s = list[i]
        if (!s) continue
        const at = clamp(t, s.a, s.b)
        r.setViewport(0, 0, w, h, b.firstChild)
        using(s, () => {
          actors(at, s.hide, false)
          renderCam(s, resolve(s, at), at)
        })
      }
    } finally {
      r.setViewport(0, 0, C.width, C.height)
    }
  }
  function addSeams() {
    const reel = $('reel')
    for (const [i, b] of [...reel.querySelectorAll('button')].entries()) {
      if (!i) continue
      const edge = document.createElement('span')
      edge.className = 'seam'
      edge.dataset.edge = i
      edge.title = '拖动调整切镜时间'
      b.before(edge)
      edge.onpointerdown = (e) => {
        if (cutting || job) return
        e.preventDefault()
        stop()
        const a = data.clips[i - 1],
          b = data.clips[i]
        const left = edge.previousElementSibling,
          right = edge.nextElementSibling
        const scale = (a.b - a.a + b.b - b.a) / (left.offsetWidth + right.offsetWidth)
        roll = { x: e.clientX, i, scale, left, right, a, b, at: a.b, bt: b.a, changed: false }
        edge.setPointerCapture(e.pointerId)
        edge.classList.add('dragging')
      }
      edge.onpointermove = (e) => {
        if (!roll || i !== roll.i) return
        const { x, scale, a, b, left, right, at, bt } = roll
        if (!roll.changed && Math.abs(e.clientX - x) < 2) return
        const d = clamp(
          (e.clientX - x) * scale,
          Math.max(a.a + 0.08 - at, b.shot.a - bt),
          Math.min(a.shot.b - at, b.b - 0.08 - bt),
        )
        if (!roll.changed) {
          remember()
          roll.changed = true
        }
        a.b = at + d
        b.a = bt + d
        left.style.flexGrow = spanOf(a)
        right.style.flexGrow = spanOf(b)
        left.querySelector('small').textContent = fmt(a.a) + ' – ' + fmt(a.b)
        right.querySelector('small').textContent = fmt(b.a) + ' – ' + fmt(b.b)
        openClip(i, false)
        dirty = true
        txt('badge', '切至 ' + b.shot.name + ' · ' + fmt(t))
      }
      edge.onpointerup = edge.onpointercancel = () => {
        if (!roll) return
        if (roll.changed) {
          roll.b.cover = capture(roll.b.shot, roll.b.a)
          save()
        }
        roll = null
        openClip(i)
      }
    }
  }

  // World-space path editing. Pointer hits are projected onto the connected courtyard surface.
  let pen = false,
    stroke = null,
    proposal = null,
    stageDots = [],
    mapDrag = null,
    droneQueue = [],
    selectedSubject = '',
    trial = false
  const isProp = () => actor >= cast().length
  const personAt = (i) =>
    i === cast().length ? stageData().prop : i === cast().length + 1 ? stageData().plant : cast()[i]
  const who = () => (actor < 0 ? null : personAt(actor))
  const performer = () => mode === 'act'
  const lane = () => (performer() ? who() : source())
  const spatial = (a, b) => Math.hypot(a.x - b.x, a.z - b.z)
  const groundY = (x, z) => host.height(x, z)
  function travel(p, q) {
    if (!p || !q || !canWalk(p.x, p.z) || !canWalk(q.x, q.z)) return false
    const n = Math.ceil(spatial(p, q) / 0.06)
    let y = groundY(p.x, p.z)
    for (let i = 1; i <= n; i++) {
      const x = mix(p.x, q.x, i / n),
        z = mix(p.z, q.z, i / n),
        h = groundY(x, z)
      if (!canWalk(x, z) || Math.abs(y - h) > 0.25) return false
      y = h
    }
    return true
  }
  function navigate(a, b) {
    if (!b || !canWalk(b.x, b.z)) return []
    if (travel(a, b)) return [b]
    const pending = [{ ...a }],
      seen = new Set()
    for (let i = 0; i < pending.length && i < 5000; i++) {
      const p = pending[i]
      if (spatial(p, b) < 0.55 && travel(p, b)) {
        let all = [b],
          v = p
        while (v.from) {
          all.unshift({ x: v.x, z: v.z })
          v = v.from
        }
        const result = []
        v = a
        for (let j = 0; j < all.length; ) {
          let last = all.length - 1
          while (last > j && !travel(v, all[last])) last--
          v = all[last]
          result.push(v)
          j = last + 1
        }
        return result
      }
      for (let x = -1; x <= 1; x++)
        for (let z = -1; z <= 1; z++) {
          if (!x && !z) continue
          const q = { x: p.x + x * 0.28, z: p.z + z * 0.28, from: p },
            id = Math.round(q.x / 0.28) + ',' + Math.round(q.z / 0.28)
          if (seen.has(id) || !travel(p, q)) continue
          seen.add(id)
          pending.push(q)
        }
    }
    return []
  }
  function pathKey(v, time) {
    return {
      x: v.x,
      y: v.y || 0,
      z: v.z,
      yaw: v.yaw ?? v.a ?? 0,
      pitch: v.pitch || 0,
      f: v.f ?? 26,
      ax: v.ax ?? 0,
      ay: v.ay ?? 0,
      t: time,
    }
  }
  function newProp(plant = false) {
    const a = {
      enabled: false,
      name: '礼盒',
      id: 'gift',
      keys: [pathKey({ x: host.cx - 0.6, y: 0.2, z: host.cz }, 0)],
      soft: true,
      waves: [],
    }
    if (plant) {
      a.name = '盆栽'
      a.id = 'pot'
      a.keys = [pathKey({ x: host.cx + 0.6, y: 0, z: host.cz }, 0)]
    }
    bake(a)
    return a
  }
  function ensureKeys(a) {
    if (!a.keys) {
      a.keys = [pathKey(a.frames[0], 0)]
      a.soft = true
    }
    return a.keys
  }
  // Rebuild the playback samples from sparse handles. The source points remain editable.
  function bake(a) {
    const ks = ensureKeys(a),
      frames = []
    let stride = 0,
      prev = null
    function generate() {
      frames.length = 0
      prev = null
      stride = 0
      for (let i = 0; i < ks.length; i++) {
        const k = ks[i],
          b = ks[i + 1],
          n = b
            ? Math.max(4, Math.ceil(spatial(k, b) * 16), Math.min(120, Math.ceil((b.t - k.t) * 18)))
            : 1
        for (let j = 0; j < n; j++) {
          const time = b ? mix(k.t, b.t, j / n) : k.t,
            v = baseAt(a, time),
            d = prev ? spatial(v, prev) : 0
          if (
            a.id !== 'gift' &&
            a.id !== 'pot' &&
            (!canWalk(v.x, v.z) || (prev && !travel(prev, v)))
          )
            return false
          stride += d
          if (prev) prev.speed = d / (time - prev.t || 1)
          const f = { x: v.x, y: v.y, z: v.z, t: time, a: v.yaw, stride, speed: 0 }
          frames.push(f)
          prev = f
        }
      }
      return true
    }
    if (!generate()) {
      if (a.soft) {
        a.soft = false
        if (!generate()) {
          a.soft = true
          return false
        }
      } else return false
    }
    if (!a.manual && frames.length > 1) {
      let angle = frames[0].a
      for (let i = 0; i < frames.length; i++) {
        const l = frames[Math.max(0, i - 2)],
          r = frames[Math.min(frames.length - 1, i + 2)]
        if (spatial(l, r) > 0.0001) angle = Math.atan2(r.x - l.x, r.z - l.z)
        frames[i].a = angle
      }
    }
    a.frames = frames
    a.duration = ks.at(-1).t
    return true
  }
  function actorPose(f) {
    const floor = groundY(f.x, f.z)
    return { ...f, floor, lift: floor + (f.y || 0) }
  }
  function linked(s) {
    if (!s?.follow) return null
    return s.follow === 'pot'
      ? stageData().plant
      : s.follow === 'gift'
        ? cast()[holderIndex()] || stageData().prop
        : cast().find((k) => k.id === s.follow)
  }
  function stretch(s, a, b) {
    const act = !!s.frames,
      from = act ? s.keys[0].t : s.a,
      to = act ? s.keys.at(-1).t : s.b
    const at = (v) => a + ((v - from) * (b - a)) / (to - from || 1)
    for (const k of s.keys) k.t = at(k.t)
    if (act) {
      s.waves = s.waves.map(at)
      bake(s)
    } else {
      if (s.raw) for (const v of s.raw) v.t = at(v.t)
      if (s.turns) for (const k of s.turns) k.t = at(k.t)
      s.a = a
      s.b = b
    }
  }
  function syncLength(s) {
    const a = linked(s)
    if (!a?.duration || !s.fit) return
    const u = a.keys?.[0].t || 0
    if (a.duration - u > 0.05 && (s.a !== u || s.b !== a.duration)) stretch(s, u, a.duration)
  }
  function recalc() {
    if (mode === 'edit') return
    const pool = new Set(
      [shot, data.draft?.shot, ...(onSet() ? data.rigs.map((r) => r.cam) : [])].filter(Boolean),
    )
    for (const s of pool) syncLength(s)
    const length = Math.max(
      data.minimum || 0,
      ...stageData().actors.map((a) => a.duration),
      stageData().holder ? 0 : stageData().prop.duration,
      stageData().plant.duration,
      mode === 'film' ? shot.b : 0,
    )
    data.duration = length || 5
    t = Math.min(t, data.duration)
  }
  function laneRange(s = lane()) {
    return performer()
      ? [s.keys[0].t, s.keys.at(-1).t]
      : current()
        ? [current().a, current().b]
        : [s.a, s.b]
  }
  function noTrial() {
    proposal = null
    trial = false
    if (!actRec) live = null
    fly = goal = null
    queue = []
    droneQueue = []
    dirty = true
  }
  function finishPath(s, at = t) {
    if (performer() && !bake(s)) {
      $('undo').click()
      note('这段路线越过了障碍，已恢复原路径')
      return false
    }
    if (!performer() && !current()) {
      s.a = Math.min(s.a, s.keys[0].t)
      s.b = Math.max(s.b, s.keys.at(-1).t)
    }
    noTrial()
    t = at
    if (current()) {
      thumb = true
      current().cover = capture(s, t)
      thumb = false
    }
    recalc()
    save()
    ui()
    return true
  }
  function routeTiming(start, duration) {
    const s = lane()
    if (
      !s ||
      current() ||
      busy() ||
      !Number.isFinite(start + duration) ||
      duration < 0.1 ||
      start < 0
    )
      return ui()
    if (performer() && s.keys.length === 1) return note('请先画出一条路径')
    const [a, b] = laneRange(),
      at = start + duration * clamp((t - a) / (b - a || 1), 0, 1)
    stop()
    remember()
    s.fit = false
    stretch(s, start, start + duration)
    finishPath(s, at)
  }
  $('startAt').onchange = (e) => routeTiming(+e.target.value, laneRange()[1] - laneRange()[0])
  $('spanSec').onchange = (e) => routeTiming(laneRange()[0], +e.target.value)
  $('duration').onchange = (e) => {
    const v = +e.target.value
    if (e.target.value !== '' && v < 0.1) return ui()
    stop()
    remember()
    data.minimum = v
    recalc()
    save()
    ui()
    if (v && data.duration > v + 0.001) note('已有更长的路径或镜头，请调整对应的时长')
  }
  $('fit').onchange = () => {
    stop()
    remember()
    shot.fit = $('fit').checked
    syncLength(shot)
    finishPath(shot, shot.a)
  }
  function prepareActor(a) {
    ensureKeys(a)
    if (!a.frames[0].t && a.frames.length === 1) bake(a)
  }
  function commitKey() {
    if (busy() || !lane() || (mode === 'edit' && !current())) return
    if (fly) flyStep(2)
    const s = lane(),
      act = performer(),
      v = act ? pathKey(live || sampleTrack(s, t), t) : { ...(proposal || baseAt(s, t)), t }
    remember()
    stop()
    if (current() && s.keys.length === 1 && s.keys[0].t < current().a) s.keys[0].t = current().a
    if (!act && t < s.a) s.a = t
    if (act && s.keys.length === 1 && t === 0) s.explicit = true
    put(s, v)
    s.explicit = true
    if (finishPath(s)) note((act ? '位置' : '构图') + '已记录 · ' + fmt(t))
  }
  $('stamp').onclick = commitKey
  $('key').onclick = commitKey
  $('revert').onclick = () => {
    stop()
    noTrial()
    ui()
  }
  $('unkey').onclick = () => {
    const s = lane(),
      k = keyAt(s)
    if (!k || s.keys.length <= 1) return
    stop()
    remember()
    s.keys = s.keys.filter((v) => v !== k)
    if (s.keys.length === 1 && !current()) {
      s.keys[0].t = performer() ? 0 : s.a
      s.explicit = false
    }
    finishPath(s)
  }
  $('smooth').onclick = () => {
    stop()
    remember()
    const s = lane()
    s.soft = !s.soft
    finishPath(s)
  }
  $('clearPath').onclick = () => {
    const s = lane()
    ask('清空这条路径？', '保留当前的位置和构图，清空其他点。可以撤销。', () => {
      stop()
      remember()
      const k = pathKey(baseAt(s, t), 0)
      s.keys = [k]
      s.explicit = false
      s.raw = null
      s.manual = false
      s.waves = []
      if (!performer()) {
        s.a = 0
        s.b = data.duration
        s.fit = false
      }
      finishPath(s, 0)
    })
  }
  $('reverse').onclick = () => {
    const s = lane(),
      a = s.keys[0].t,
      b = s.keys.at(-1).t
    stop()
    remember()
    s.keys = s.keys.reverse().map((k) => ({ ...k, t: a + b - k.t }))
    if (performer()) {
      s.manual = false
      s.waves = s.waves.map((v) => a + b - v).sort((x, y) => x - y)
    } else s.raw = null
    finishPath(s, a)
  }
  function available() {
    return [...cast(), stageData().prop, stageData().plant, ...data.shots].filter(
      (v) => v !== lane() && v.keys?.length > 1,
    )
  }
  function pointsOf(s) {
    return s.keys.map((k) =>
      s.frames ? { x: k.x, z: k.z, t: k.t } : { ...resolve(s, k.t), t: k.t },
    )
  }
  $('reuse').onchange = (e) => {
    const from = available().find((v) => v.id === e.target.value),
      s = lane()
    e.target.value = ''
    e.target.blur()
    if (!from) return
    const pts = using(from, () => pointsOf(from))
    if (
      performer() &&
      !isProp() &&
      pts.some((p, i) => !canWalk(p.x, p.z) || (i && !travel(pts[i - 1], p)))
    )
      return note('目标路线经过不可通行区域')
    stop()
    remember()
    const first = pts[0].t,
      last = pts.at(-1).t
    if (!performer()) {
      const old = { ...s }
      s.keys = pts.map((p) => {
        const v = resolve(old, p.t)
        const k = relative(s, { ...v, x: p.x, z: p.z }, p.t)
        k.y = baseAt(old, p.t).y
        return k
      })
      Object.assign(s, { a: first, b: last, explicit: true, fit: false, raw: null })
    } else {
      s.keys = pts.map((p) => pathKey({ ...p, y: s.keys[0].y }, p.t))
      s.manual = false
      s.waves = []
    }
    s.soft = from.soft
    if (finishPath(s, first)) note('已复制 ' + from.name + ' 的路径 · 可独立调整')
  }
  function timePoint(v) {
    const s = lane(),
      k = keyAt(s)
    if (!k) return ui()
    const i = s.keys.indexOf(k)
    remember()
    stop()
    t = clamp(
      v,
      Math.max(0, current()?.a || 0, (s.keys[i - 1]?.t ?? -0.04) + 0.04),
      Math.min(current()?.b ?? Infinity, (s.keys[i + 1]?.t ?? Infinity) - 0.04),
    )
    k.t = t
    if (!performer() && !current()) {
      s.fit = false
      if (!i) s.a = t
      if (i === s.keys.length - 1 && i) s.b = t
    }
    finishPath(s, t)
  }
  $('pointTime').onchange = (e) => timePoint(+e.target.value)
  for (const dir of [-1, 1])
    $(dir === 1 ? 'laterKey' : 'earlierKey').onclick = () => {
      const ks = lane().keys.filter((k) => !current() || (k.t >= lo && k.t <= hi)),
        v = dir === 1 ? ks.find((k) => k.t > t + 0.025) : ks.findLast((k) => k.t < t - 0.025)
      if (v) {
        stop()
        t = v.t
        ui()
      }
    }
  $('altitude').onchange = (e) => {
    const s = lane(),
      y = Math.max(+e.target.value, performer() ? 0 : 0.1)
    if (performer()) {
      ready()
      live.y = y
      trial = true
    } else {
      const v = viewPose()
      modify(relative(s, { ...v, y: y + groundY(v.x, v.z) }, t))
    }
    commitKey()
  }
  function routeUI() {
    const act = performer(),
      s = lane(),
      cam = !act,
      edit = mode === 'edit',
      active = act ? !!s : !edit || !!current(),
      rec = !!(record || actRec),
      showTools = active && !edit && !rec && !choice && !placing
    show('tools', showTools || rec)
    show('timing', showTools || (!!current() && !sequence))
    show('pen', !edit)
    show('active', !edit)
    document.body.classList.toggle('pen', pen)
    $('pen').classList.toggle('on', pen)
    $('pen').lastElementChild.textContent = pen ? '完成绘制' : '画路径'
    show('reuse', showTools)
    show('clearPath', showTools)
    show('reverse', showTools)
    show('stamp', showTools)
    show('revert', !!(proposal || trial) && !rec)
    show('key', edit)
    show('keyTools', !!(active && !rec && !sequence && (!act || s.keys.length > 1)))
    if (!active) return
    if (act) ensureKeys(s)
    if (!edit && !rec && !running && !placing && !choice)
      txt(
        'badge',
        pen
          ? '绘制中 · ' + (act ? s.name : '摄影机')
          : act
            ? (s.keys.length > 1 ? '路径 · ' : '摆放 · ') + s.name
            : proposal
              ? '临时构图'
              : '取景 · ' + (s.follow ? '跟拍' : '自由拍'),
      )
    txt('active', act ? s.name : '摄影机')
    const pending = !!(proposal || trial)
    $('stamp').classList.toggle('pending', pending)
    txt('stamp', act ? '记录位置' : '记录构图')
    if (showTools) {
      const list = available()
      $('reuse').replaceChildren(
        new Option('复制路径', ''),
        ...list.map((v) => new Option(v.name, v.id)),
      )
      $('reuse').disabled = !list.length
      $('clearPath').disabled = $('reverse').disabled = s.keys.length < 2
    }
    if (!edit) {
      const [a, b] = laneRange()
      $('startAt').value = +a.toFixed(2)
      $('spanSec').value = +(b - a).toFixed(2)
      $('startAt').disabled = $('spanSec').disabled = act && s.keys.length === 1
      txt('mapName', pen ? '画路径' : act ? '点地图移动' : '点地图移机')
      if (!placing && !choice)
        txt(
          'hint',
          pen
            ? rec
              ? '画线接管移动 · WASD 可随时接手'
              : '点地面或地图加点，按住画线 · 完成绘制后可拖动圆点 · 空格预演'
            : rec
              ? '点地面或画线移动 · WASD 接管 · 空格暂停'
              : pending
                ? '试调中 · 按 K 写入当前时间，或恢复原画面'
                : act
                  ? '点地面或 WASD 试走 · 拖动换起点 · 画路径或开始表演'
                  : 'WASD 移机 · 拖动转向 · 滚轮缩放 · Q / E 升降',
        )
    } else if (proposal) txt('hint', '临时构图 · 点「记录构图」只修改本段，Esc 恢复')
    if (cam && !edit) {
      const focus = linked(s)
      show('fitLabel', !!focus?.duration)
      $('fit').checked = !!s.fit
      for (const b of $('presets').children) b.classList.toggle('on', s.rig === b.dataset.shot)
      txt('methodName', s.follow ? '跟随取景' : '自由取景')
      txt(
        'targetHint',
        s.follow
          ? '跟随控制位置，看向控制朝向。可分别指定人或物。'
          : '选跟随对象或直接点上方视角。准星可在画面选人或物。',
      )
    }
    show('raw', cam && !!s.raw)
    $('smooth').classList.toggle('on', !!s.soft)
    show('startAt', !edit)
    show('spanSec', !edit)
    $('startAt').parentElement.hidden = $('spanSec').parentElement.hidden = edit
  }
  function routeClock() {
    const s = lane()
    if (!s?.keys || busy() || (mode === 'edit' && !current())) return
    const k = keyAt(s)
    for (const b of $('marks').querySelectorAll('.mark'))
      b.classList.toggle('on', s.keys[b.dataset.key] === k)
    $('unkey').disabled = !k || s.keys.length < 2
    const set = (el, v) => {
      if (document.activeElement !== el) el.value = v
    }
    $('pointTime').disabled = !k
    set($('pointTime'), k ? +k.t.toFixed(2) : '')
    const v = performer() ? live || baseAt(s, t) : viewPose()
    set($('altitude'), +(performer() ? v.y || 0 : v.y - groundY(v.x, v.z)).toFixed(2))
    txt('keyInfo', s.keys.length > 1 ? '拖菱形改时间 · 拖地图圆点改位置' : '按 K 记录关键帧')
  }

  function penMode() {
    if (pause) return
    if (!pen && !busy()) {
      if (fly) flyStep(2)
      running = sequence = false
      keys.clear()
      goal = null
      queue = []
    }
    collapsed = false
    pen = !pen
    stroke = null
    ui()
  }
  $('pen').onclick = penMode
  function planePoint(e) {
    let r
    if (stroke?.basis) {
      const { cam, rect } = stroke.basis,
        rr = new T.Raycaster()
      rr.setFromCamera(
        {
          x: ((e.clientX - rect.left) / rect.width) * 2 - 1,
          y: 1 - ((e.clientY - rect.top) / rect.height) * 2,
        },
        cam,
      )
      r = rr.ray
    } else r = ray(e).ray
    if (r.direction.y > -0.005) return null
    const ground = resolveTerrainGroundHit(r.origin.toArray(), r.direction.toArray(), 0)
    let v = ground
      ? vec(ground.x, ground.y, ground.z)
      : r.intersectPlane(new T.Plane(vec(0, 1, 0), 0), vec())
    if (!v || !host.inside(v.x, v.z)) return null

    for (let j = 0; j < 4; j++) {
      const y = groundY(v.x, v.z)
      if (Math.abs(v.y - y) < 0.002) break
      const w = r.intersectPlane(new T.Plane(vec(0, 1, 0), -y), vec())
      if (!w) break
      v = w
    }
    return v
  }
  function startStroke(e, mini) {
    if (!pen || e.button !== 0 || pause || choice || !lane()) return false
    const el = mini ? map : C
    el.setPointerCapture(e.pointerId)
    running = false
    stroke = {
      pts: [],
      mini,
      invalid: null,
      basis: mini ? null : { cam: world.cam.clone(), rect: C.getBoundingClientRect() },
    }
    ink(e)
    return true
  }
  function ink(e) {
    const { mini, pts, invalid } = stroke
    const p = mini ? ground(coords(e)) : planePoint(e)
    if (!p || invalid) return
    const q = { x: p.x, z: p.z }
    if (pts.length && spatial(pts.at(-1), q) < 0.11) return
    if (performer() && !isProp() && (!canWalk(q.x, q.z) || (pts.length && !travel(pts.at(-1), q))))
      stroke.invalid = q
    else pts.push(q)
    dirty = true
  }
  function thin(points, tol = 0.18) {
    if (points.length < 3) return points
    const out = [points[0]],
      human = performer() && !isProp()
    function visit(i, j) {
      const p = points[i],
        q = points[j],
        dx = q.x - p.x,
        dz = q.z - p.z
      let dist = tol,
        k = -1
      for (let m = i + 1; m < j; m++) {
        const o = points[m],
          u = clamp(((o.x - p.x) * dx + (o.z - p.z) * dz) / (dx * dx + dz * dz || 1), 0, 1)
        const d = Math.hypot(o.x - p.x - u * dx, o.z - p.z - u * dz)
        if (d > dist) {
          dist = d
          k = m
        }
      }
      if (k < 0 && j > i + 1 && human && !travel(p, q)) k = (i + j) >> 1
      if (k >= 0) {
        visit(i, k)
        visit(k, j)
      } else out.push(q)
    }
    visit(0, points.length - 1)
    return out
  }
  function endStroke() {
    const { pts, invalid } = stroke
    stroke = null
    dirty = true
    if (!pts.length) return note('请从可通行的地面开始，也可以在小地图画')
    const s = lane(),
      act = performer(),
      human = act && !isProp(),
      pts2 = thin(pts)
    const start = actRec ? live : record ? viewPose() : pointsOf(s).at(-1)
    let from = pts2[0]
    const join = human ? navigate(start, from) : [from]
    if (!join.length) return note('无法到达起点')
    let targets = join.concat(pts2.slice(1))
    if (dub?.drawing && !dub.started) {
      if (invalid) return note('这段路线穿过了障碍，请重新画线')
      return redrawPart(targets)
    }
    if (actRec || record || session) {
      if (session && performer()) takeControl()
      startDubTime()
      keys.clear()
      if (act) {
        goal = targets.shift()
        queue = targets
      } else {
        fly = null
        droneQueue = targets
        nextFly()
      }
      return
    }
    remember()
    if (!act && s.keys.length === 1 && !s.explicit && pts2.length > 1) {
      const v = viewPose()
      s.keys = [{ ...relative(s, { ...v, x: from.x, z: from.z }, s.a), y: s.keys[0].y }]
      targets = pts2.slice(1)
    }
    let k = s.keys.at(-1),
      p = pointsOf(s).at(-1)
    const before = s.keys.length,
      initial = s.keys[0].t
    for (const next of targets) {
      const d = spatial(next, p)
      if (d < 0.06) continue
      const at = k.t + Math.max(0.08, d / (act ? 1.5 : 2.6))
      if (act) k = pathKey({ ...next, y: k.y }, at)
      else {
        const v = relative(s, { ...resolve(s, at, k), x: next.x, z: next.z }, at)
        k = { ...k, x: v.x, z: v.z, t: at }
      }
      s.keys.push(k)
      p = next
    }
    if (s.keys.length === before) {
      history.pop()
      return note('再画远一些')
    }
    s.manual = false
    s.explicit = true
    s.raw = null
    if (!act) {
      s.a = initial
      s.b = k.t
      syncLength(s)
    }
    if (finishPath(s, initial))
      note(
        invalid
          ? '遇到障碍，已保留可走部分'
          : '+ ' + (s.keys.length - before) + ' 个点 · 继续画，或按空格预演',
      )
  }
  function nextFly() {
    const next = droneQueue.shift()
    if (!next) return
    const a = viewPose()
    fly = { a, b: { ...a, ...next }, u: 0, seconds: Math.max(0.15, spatial(a, next) / 2.8) }
  }
  function paintStroke(c, pt) {
    if (!stroke) return
    const { pts, invalid } = stroke,
      aa = pts.map(pt)
    line(c, aa, '#132221', 6)
    line(c, aa, '#ffc75a', 3)
    if (aa.length) dot(c, aa.at(-1), '#ffdf90', 5)
    if (invalid) {
      if (aa.length) line(c, [aa.at(-1), pt(invalid)], '#ff746c', 4)
      dot(c, pt(invalid), '#ff746c', 8, '×')
    }
  }
  function drawHandles(c, pt, mini) {
    const s = lane(),
      set = mini ? nodes : stageDots
    if (!s || busy() || (mode === 'edit' && !current()) || (s.keys.length < 2 && !s.explicit))
      return
    s.keys.forEach((k, i) => {
      if (k.t < bounds()[0] || k.t > bounds()[1]) return
      const pos = pt(performer() ? k : resolve(s, k.t)),
        u = { ...pos },
        r = mini ? 7 : 9
      for (
        let j = 0;
        j < 26 && set.some((n) => Math.hypot(n.x - u.x, n.y - u.y) < r * 2 + 1);
        j++
      ) {
        u.x = pos.x + Math.cos(j * 1.3) * (2 * r + Math.floor(j / 5) * 10)
        u.y = pos.y + Math.sin(j * 1.3) * (2 * r + Math.floor(j / 5) * 10)
      }
      if (!Number.isFinite(u.x + u.y)) return
      line(c, [pos, u], '#ffe59c', 1)
      set.push({ ...u, k, i, pos })
      dot(c, u, keyAt(s) === k ? '#fff' : '#ffda74', r, i + 1)
    })
  }
  function dragStart(e, mini) {
    if (busy() || placing || choice || e.button !== 0) return false
    const el = mini ? map : C,
      r = el.getBoundingClientRect(),
      p = { x: e.clientX - r.left, y: e.clientY - r.top }
    const node = (mini ? nodes : stageDots).find((n) => Math.hypot(p.x - n.x, p.y - n.y) < 11)
    if (!node) return false
    el.setPointerCapture(e.pointerId)
    stop()
    t = node.k.t
    mapDrag = { ...node, mini, from: p, x: e.clientX, y: e.clientY, changed: false }
    dirty = true
    return true
  }
  function dragMove(e) {
    const d = mapDrag,
      dx = e.clientX - d.x,
      dy = e.clientY - d.y
    if (!d.changed && Math.hypot(dx, dy) < 3) return
    const r = C.getBoundingClientRect()
    const q = d.mini
      ? ground({ x: d.pos.x + dx, y: d.pos.y + dy })
      : planePoint({ clientX: r.left + d.pos.x + dx, clientY: r.top + d.pos.y + dy })
    if (!q) return
    if (!d.changed) {
      remember()
      d.changed = true
    }
    const s = lane(),
      k = d.k
    if (performer()) {
      if (
        !isProp() &&
        (!canWalk(q.x, q.z) ||
          (d.i > 0 && !travel(s.keys[d.i - 1], q)) ||
          (s.keys[d.i + 1] && !travel(q, s.keys[d.i + 1])))
      )
        return note('这里无法通行')
      k.x = q.x
      k.z = q.z
      s.manual = false
      bake(s)
    } else {
      const n = relative(s, { ...resolve(s, t), x: q.x, z: q.z }, t)
      k.x = n.x
      k.z = n.z
    }
    dirty = true
  }
  function endDrag() {
    const d = mapDrag
    mapDrag = null
    if (d.changed) finishPath(lane())
    else ui()
  }
  function lanes() {
    const list = [...cast()]
    if (who() === stageData().prop || (stageData().prop.duration && !stageData().holder))
      list.push(stageData().prop)
    if (who() === stageData().plant || stageData().plant.duration) list.push(stageData().plant)
    return list
  }
  $('plantBtn').onclick = () => selectActor(cast().length + 1)

  function makeMarks() {
    const s = lane(),
      ed = mode === 'edit'
    if (!s || busy() || (ed && !current())) return
    const [a, b] = laneRange()
    if (!ed && b > a) {
      const handle = document.createElement('div')
      handle.id = 'moveBar'
      handle.title = '拖动整段移动时间'
      handle.style.left = pct(a)
      handle.style.width = parseFloat(pct(b)) - parseFloat(pct(a)) + '%'
      $('marks').append(handle)
    }
    for (const [i, k] of s.keys.entries()) {
      if (k.t < bounds()[0] || k.t > bounds()[1] || (s.keys.length === 1 && !s.explicit && !ed))
        continue
      const el = document.createElement('button')
      el.className = 'mark'
      el.dataset.key = i
      el.title = '第 ' + (i + 1) + ' 点 · ' + fmt(k.t)
      el.style.left = pct(k.t)
      if (performer()) el.style.top = ((lanes().indexOf(who()) + 0.5) / lanes().length) * 100 + '%'
      $('marks').append(el)
    }
  }
  function scrub(e) {
    const b = $('scrub').getBoundingClientRect(),
      [a, z] = bounds(),
      s = lane()
    let at = clamp(mix(a, z, (e.clientX - b.left) / b.width), a, z)
    const d = markDrag
    if (d?.k || d?.shift) {
      const dx = e.clientX - d.x
      at = d.k?.t ?? d.start
      if (Math.abs(dx) > 3 || d.changed) {
        if (!d.changed) {
          remember()
          d.changed = true
        }
        const change = (dx / b.width) * (z - a)
        if (d.shift) {
          const q = Math.max(change, -d.start)
          stretch(s, d.start + q, d.end + q)
          at = d.start + q
        } else {
          const i = d.i
          at = clamp(
            d.old + change,
            Math.max(a, (s.keys[i - 1]?.t ?? -0.04) + 0.04),
            Math.min(z, (s.keys[i + 1]?.t ?? Infinity) - 0.04),
          )
          d.k.t = at
          if (!performer() && !current() && s.keys.length > 1) {
            if (!i) s.a = at
            if (i === s.keys.length - 1) s.b = at
          }
          if (performer()) bake(s)
        }
        s.fit = false
        $('marks').replaceChildren()
        makeMarks()
      }
    }
    t = at
    clock()
    dirty = true
  }
  $('scrub').onpointerdown = (e) => {
    if (!dub && e.shiftKey && !busy() && routeBounds()) openDub(true)
    if (dub) return markPart(e)
    if (busy()) return
    stop()
    $('scrub').setPointerCapture(e.pointerId)
    const i = e.target.dataset.key
    markDrag = { x: e.clientX }
    if (i != null) {
      const k = lane().keys[+i]
      Object.assign(markDrag, { i: +i, k, old: k.t })
    }
    if (e.target.id === 'moveBar') {
      const [start, end] = laneRange()
      Object.assign(markDrag, { shift: true, start, end })
    }
    scrub(e)
  }
  $('scrub').onpointermove = (e) => {
    if (boxDrag) return adjustPart(e)
    if (markDrag) scrub(e)
  }
  $('scrub').onpointerup = $('scrub').onpointercancel = () => {
    if (dub) {
      boxDrag = null
      return
    }
    const d = markDrag
    markDrag = null
    if (d?.changed) {
      if (!current()) data.duration = Math.max(data.duration, laneRange()[1])
      finishPath(lane())
    } else ui()
  }

  let releaseFrames
  function syncCapture() {
    // Rehearsal also uses the recorder internally. Freeze it like playback.
    const taking = session ? !session.practice : !!(record || actRec)
    if (job || countdown || (taking && !pause) || (cutting && running)) {
      releaseFrames ??= retainViewportFrames()
    } else {
      releaseFrames?.()
      releaseFrames = undefined
    }
  }
  function ui() {
    syncCapture()
    if (!choice && !tuning?.picking) {
      if (scout) {
        keys.clear()
        gesture = null
      }
      scout = null
      clearTargetHover()
    }
    document.body.dataset.page = mode
    dirty = true
    const a = mode === 'act',
      f = mode === 'film',
      ed = mode === 'edit',
      s = source(),
      c = current(),
      rec = !!(actRec || record),
      has = actor >= 0 && a
    for (const k of ['act', 'film', 'edit']) {
      $(k).classList.toggle('on', mode === k)
      $(k).disabled = busy()
    }
    $('clay').classList.toggle('on', white)
    $('undo').disabled = busy() || !history.length
    show('setTools', a)
    show('methods', f)
    show('editing', ed)
    show('actors', a)
    show('camera', f && !rec)
    show('eyes', has && !isProp())
    show('overview', has && !rec)
    show('library', !a && !rec)
    show('trim', ed)
    show('assembly', ed)
    show('guide', a && !lanes().length && !has && !placing)
    show('cancelPick', placing || choice)
    show('cancel', rec)
    show('export', !a && !rec && (!ed || data.clips.length))
    if (!a) label('export', 'Download', ed ? '导出成片' : '导出镜头')
    show('keyTools', !a && !rec && (!sequence || !running) && (!ed || c))
    show('record', has || f)
    show('save', !rec && !ed && !placing)
    show('back', !busy())
    show(
      'play',
      !placing &&
        (rec ||
          !a ||
          cast().length ||
          has ||
          stageData().prop.duration ||
          stageData().plant.duration),
    )
    $('save').disabled = false
    const playing = rec ? !pause : running
    label('play', playing ? 'Pause' : 'Play', playing ? '暂停' : rec ? '继续' : '预演')
    label(
      'record',
      rec ? 'Check' : 'Circle',
      rec
        ? a
          ? '完成表演'
          : '完成拍摄'
        : a
          ? who()?.duration
            ? t > 0 && t < who().duration - 0.04
              ? '从这里续录'
              : '重新表演'
            : '开始表演'
          : '开始拍摄',
    )
    label('save', a ? 'Video' : 'Check', a ? '用当前画面拍摄' : opened ? '另存镜头' : '保存镜头')
    $('badge').classList.toggle('live', rec)
    txt(
      'badge',
      choice
        ? '点选' + (choice === 'follow' ? '跟随对象' : '看向目标')
        : placing
          ? '点地面放置人物'
          : rec
            ? pause
              ? '已暂停'
              : a
                ? '正在表演 · ' + who().name
                : '正在拍摄'
            : a
              ? running
                ? '预演中'
                : has
                  ? '摆放 · ' + who().name
                  : '全场 · 布置'
              : ed
                ? sequence
                  ? '成片回放'
                  : c
                    ? '仅调整此段'
                    : '素材预览'
                : running
                  ? '预演 · ' + method[s.mode]
                  : '取景 · ' + method[s.mode],
    )
    txt(
      'hint',
      a
        ? actRec
          ? '点地面行走 · WASD 接管 · Shift 加速 · 空格暂停'
          : has
            ? '拖动换起点 · 点地面或 WASD 试走 · 开始表演才录制'
            : '拖动画面观察 · 滚轮缩放 · 可直接拍摄空景'
        : ed
          ? c
            ? '调整画面只影响此段 · 拖动下方片段换序'
            : '选入点和出点，加入成片 · 同一镜头可以重复使用'
          : s.mode === 'path'
            ? '定 A → 调整画面 → 定 B · 中途暂停调整可加运镜点'
            : record
              ? 'WASD 移动 · 空格暂停 · 完成拍摄后自动保存'
              : 'WASD 移动 · 拖动转向 · 滚轮缩放 · Q 降 E 升',
    )
    $('pins').replaceChildren()
    if (a) {
      $('person').disabled = busy()
      $('duration').disabled = $('holder').disabled = busy()
      const empty =
        !data.minimum &&
        !lanes().some((a) => a.duration) &&
        !data.shots.length &&
        !data.clips.length
      $('duration').placeholder = '自动'
      $('duration').value = empty ? '' : +data.duration.toFixed(2)
      for (const b of $('eyes').children) b.classList.toggle('on', b.dataset.eye === eye)
      $('cast').replaceChildren(
        ...cast().map((v, i) => {
          const b = document.createElement('button')
          b.dataset.actor = i
          b.classList.toggle('on', actor === i)
          b.style.setProperty('--tone', color(i))
          b.innerHTML =
            '<em>' + escapeText(v.name) + '</em>' + (v.duration ? fmt(v.duration) : '待表演')
          b.disabled = busy()
          b.onclick = () => selectActor(i)
          if (eye === 'top') {
            const pin = document.createElement('button')
            pin.textContent = v.name
            pin.dataset.person = i
            pin.hidden = true
            pin.classList.toggle('on', actor === i)
            pin.style.setProperty('--tone', color(i))
            pin.onpointerdown = (e) => pointerDown(e, i)
            pin.onpointerenter = (e) => {
              if (choice) highlightAt(e, i)
            }
            pin.onpointerleave = clearTargetHover
            pin.disabled = busy()
            $('pins').append(pin)
          }
          return b
        }),
      )
      show('none', !cast().length && !has)
      $('selectGift').disabled = busy()
      $('selectGift').classList.toggle('on', has && who() === stageData().prop)
      $('plantBtn').classList.toggle('on', has && who() === stageData().plant)
      $('plantBtn').disabled = busy()
      show('roleTools', has && !isProp())
      show('face', cast().length > 1)
      show('wave', actRec)
      show('removeActor', !busy())
      $('holder').replaceChildren(
        new Option('独立移动', ''),
        ...cast().map((v) => new Option('人物' + v.name + '携带', v.id)),
      )
      $('holder').value = stageData().holder
    } else {
      if (f) {
        options($('follow'), s.follow, '不跟随')
        options($('look'), s.look, '手动转向')
        for (const b of $('presets').children)
          b.classList.toggle('on', s.orbit && b.dataset.shot === 'orbit')
      } else {
        txt('clipName', c ? '片段 ' + (clip + 1) : '选取素材')
        txt('scope', s.name + (c ? ' · 只改此段' : ''))
        txt('trimTitle', c ? '裁剪片段' : '选取素材')
        $('tin').value = +lo.toFixed(2)
        $('tout').value = +hi.toFixed(2)
        show('moveClip', c)
        show('insert', !c)
        txt('insert', '加入成片 · ' + fmt(hi - lo))
        $('left').disabled = clip <= 0
        $('right').disabled = clip === data.clips.length - 1
        $('moviePlay').disabled = !data.clips.length
        $('split').disabled = !c
        txt('sequence', data.clips.length + ' 段 · ' + fmt(sum()))
        $('reel').replaceChildren(
          ...data.clips.map((k, i) => {
            const b = document.createElement('button')
            b.dataset.clip = i
            b.classList.toggle('on', i === clip)
            b.style.flexGrow = spanOf(k)
            b.innerHTML =
              '<img draggable="false"><span>' +
              (i + 1) +
              ' · ' +
              escapeText(k.shot.name) +
              '<small>' +
              fmt(k.a) +
              ' – ' +
              fmt(k.b) +
              (k.rate ? ' → ' + fmt(spanOf(k)) : '') +
              '</small></span><i hidden></i>'
            b.firstChild.src = k.cover || k.shot.image
            b.onclick = () => openClip(i)
            b.draggable = true
            b.disabled = !!cutting
            b.ondragstart = (e) => e.dataTransfer.setData('text/plain', String(i))
            b.ondragover = (e) => e.preventDefault()
            b.ondrop = (e) => {
              e.preventDefault()
              const n = +e.dataTransfer.getData('text/plain')
              if (data.clips[n]) {
                clip = n
                swap(i)
              }
            }
            return b
          }),
        )
        addSeams()
        if (!data.clips.length) txt('reel', '从右侧选镜头，设置入点和出点后加入成片。')
      }
      show('fresh', f)
      show('noShots', !data.shots.length)
      if (f) {
        txt(
          'targetHint',
          s.hasA && s.follow
            ? '路线跟着目标一起移动，看向可另选人或物。'
            : s.mode === 'free'
              ? '固定画面直接保存，手动运镜点「开始拍摄」。'
              : s.mode === 'follow'
                ? '跟随决定位置，看向决定朝向。可点右侧准星在画面中选目标。'
                : '可以边走路线，边看向指定的人或物。',
        )
      }
      txt('libTitle', '已存镜头 · ' + data.shots.length)
      $('shots').replaceChildren(
        ...data.shots.map((v, i) => {
          const el = document.createElement('div')
          el.className = 'shot' + ((f ? opened : !c && material?.id) === v.id ? ' on' : '')
          el.innerHTML =
            '<button><img><span>' +
            escapeText(v.name) +
            '<small>' +
            method[v.mode] +
            ' · ' +
            fmt(v.b - v.a) +
            '</small></span></button><button class="trash" title="删除镜头"></button>'
          const b = el.firstChild
          b.dataset.shotIndex = i
          b.firstChild.src = v.image
          b.onclick = () => openShot(v)
          el.lastChild.append(icon('Trash2'))
          el.lastChild.onclick = () => removeShot(v)
          return el
        }),
      )
      $('smooth').classList.toggle('on', s.soft)
      show('raw', s.raw)
    }
    const mapOn = !choice && !placing && (a ? has : (!sequence || !running) && (f || c))
    show('navigator', mapOn && !collapsed)
    show('reopen', mapOn && collapsed)
    txt('mapName', a ? '点地图行走' : '点地图移机')
    show('scrub', !a || lanes().length)
    show('scale', !a || lanes().length)
    $('scrub').style.height = (a ? Math.max(32, lanes().length * 26) : 36) + 'px'
    $('tracks').replaceChildren()
    for (let i = 0; i < (a ? lanes().length : 1); i++) {
      const b = document.createElement('div')
      b.className = 'lane'
      b.style.setProperty('--tone', a ? color(i) : ed ? '#a6dbcb' : '#ebcf90')
      b.append(document.createElement('i'), document.createElement('span'))
      $('tracks').append(b)
    }
    $('marks').replaceChildren()
    makeMarks()
    $('scale').replaceChildren(
      ...Array.from({ length: 6 }, (_, i) => {
        const b = document.createElement('span'),
          [u, v] = bounds()
        b.textContent = fmt(mix(u, v, i / 5))
        return b
      }),
    )
    syncBoard()
    routeUI()
    dubUI()
    studioUI()
    setUI()
    syncRack()
    tuneUI()
    clock()
  }
  function pct(at) {
    const [a, b] = bounds()
    return clamp((at - a) / (b - a || 1), 0, 1) * 100 + '%'
  }
  function clock() {
    syncTimes()
    routeClock()
    if (!session && !(simple && mode !== 'edit' && !dub && shot)) {
      const end = Math.max(t, bounds()[1])
      txt(
        'clock',
        fmt(t) +
          (actRec || record
            ? ' · 录制中'
            : performer() && !data.minimum && !lanes().some((a) => a.duration) && !data.shots.length
              ? ''
              : ' / ' + fmt(end)),
      )
    }
    $('needle').style.left = pct(t)
    dubClock()
    setClock()
    tuneClock()
    for (const [i, b] of [...$('tracks').children].entries()) {
      const a = mode === 'act',
        v = a
          ? actRec && who() === lanes()[i]
            ? t
            : lanes()[i].duration
          : cutting
            ? t
            : mode === 'edit'
              ? hi
              : record
                ? t
                : source().b
      const u = a
        ? lanes()[i].keys?.[0]?.t || 0
        : cutting
          ? cutting.first
          : mode === 'edit'
            ? lo
            : record
              ? record.start
              : source().a
      b.firstChild.style.left = pct(u)
      b.firstChild.style.width = parseFloat(pct(v)) - parseFloat(pct(u)) + '%'
      b.lastChild.textContent = a
        ? lanes()[i].name + '   ' + (v ? fmt(v) : '待表演')
        : mode === 'edit'
          ? source().name
          : method[shot.mode]
    }
    if (mode === 'edit')
      for (const [i, b] of [...$('reel').querySelectorAll('button')].entries()) {
        if (!b.lastChild?.style) continue
        b.lastChild.hidden = clip !== i || !!cutting
        b.lastChild.style.left = pct(t)
      }
  }
  function surface(el) {
    const w = el.clientWidth,
      h = el.clientHeight
    if (!w || !h) return
    if (el.width !== w * 2 || el.height !== h * 2) {
      el.width = w * 2
      el.height = h * 2
    }
    const c = el.getContext('2d')
    c.setTransform(2, 0, 0, 2, 0, 0)
    c.clearRect(0, 0, w, h)
    c.textBaseline = 'middle'
    c.textAlign = 'center'
    c.lineCap = c.lineJoin = 'round'
    c.font = 'bold 11px system-ui'
    return c
  }
  function line(c, path, color, width = 2, dash = []) {
    if (!path.length) return
    c.beginPath()
    for (const p of path) c.lineTo(p.x, p.y)
    c.setLineDash(dash)
    c.strokeStyle = color
    c.lineWidth = width
    c.stroke()
    c.setLineDash([])
  }
  function dot(c, q, color, r = 6, n = '') {
    c.beginPath()
    c.arc(q.x, q.y, r, 0, pi * 2)
    c.fillStyle = color
    c.fill()
    c.strokeStyle = '#161919'
    c.lineWidth = 1.4
    c.stroke()
    if (n) {
      c.fillStyle = '#121716'
      c.fillText(n, q.x, q.y)
    }
  }
  function screen(p, y = groundY(p.x, p.z) + 0.03) {
    const v = vec(p.x, y, p.z).project(world.cam)
    return { x: ((1 + v.x) * C.clientWidth) / 2, y: ((1 - v.y) * C.clientHeight) / 2 }
  }
  function routes(c, pt, ps, mini) {
    lanes().forEach((a, i) => {
      if (dub && performer() && a === who() && dub.phase !== 'review') return
      const tr = actRec && who() === a ? actRec : a
      if (tr.frames.length > 1 && (!pick || personAt(pick.i) !== a)) {
        const past = [],
          next = []
        for (const f of tr.frames) (f.t <= t ? past : next).push(pt(f))
        past.push(pt(ps[i] || (a === stageData().plant ? plant.position : box.position)))
        next.unshift(pt(ps[i] || (a === stageData().plant ? plant.position : box.position)))
        line(c, past, '#19222388', 4)
        line(c, past, color(i), 2)
        line(c, next, '#19222388', 4)
        line(c, next, color(i), 2, [6, 5])
        const q = pt(tr.frames.at(-1))
        if (tr !== actRec) dot(c, q, color(i), mini ? 3 : 6)
        if (!mini && tr !== actRec) {
          c.fillStyle = '#162021dc'
          c.fillRect(q.x - 33, q.y + 10, 66, 20)
          c.fillStyle = color(i)
          c.fillText(a.name + ' · ' + fmt(a.duration), q.x, q.y + 20)
          let last = next[0]
          for (const u of next)
            if (Math.hypot(u.x - last.x, u.y - last.y) > 43) {
              c.save()
              c.translate(u.x, u.y)
              c.rotate(Math.atan2(u.y - last.y, u.x - last.x))
              line(
                c,
                [
                  { x: -6, y: -5 },
                  { x: 0, y: 0 },
                  { x: -6, y: 5 },
                ],
                color(i),
                3,
              )
              c.restore()
              last = u
            }
        }
      }
      if (mini)
        dot(
          c,
          pt(ps[i] || (a === stageData().plant ? plant.position : box.position)),
          color(i),
          8,
          a.name,
        )
    })
    if (goal && live) {
      const path = [live, goal, ...queue].map((p) => pt(p))
      line(c, path, color(actor), 2, [6, 4])
      dot(c, path.at(-1), color(actor))
    }
  }
  let nodes = []
  const map = $('map'),
    mapPoint = (p) => ({
      x: map.clientWidth / 2 + (p.x - host.cx) * mapScale,
      y: map.clientHeight / 2 + (p.z - host.cz) * mapScale,
    })
  function drawLayout(c, w, h, pt, scale) {
    host.layout(c, w, h, pt, scale)
    if (plant.visible) dot(c, pt(plant.position), '#a9de85', 4)
  }
  function drawMap(ps, v) {
    if ($('navigator').hidden) return
    const c = surface(map)
    if (!c) return
    const w = map.clientWidth,
      h = map.clientHeight,
      s = source(),
      pt = mapPoint
    nodes = []
    const pts = []
    if (mode !== 'act') {
      const [a, b] = bounds()
      if (dub && dub.phase !== 'review') pts.push(...dub.historyPath)
      else if (record) for (const p of record.samples) pts.push(resolve(s, p.t, p))
      else for (let i = 0; i <= 80; i++) pts.push(resolve(s, mix(a, b, i / 80)))
    }
    if (!mapDrag && !stroke)
      mapScale =
        Math.min(w / 26, h / 18) /
        Math.max(
          1,
          ...[...pts, ...(v ? [v] : [])].map((p) =>
            Math.max(Math.abs(p.x - host.cx) / 11, Math.abs(p.z - host.cz) / 7.6),
          ),
        )
    drawLayout(c, w, h, pt, mapScale)
    if (!dub || dub.phase === 'review') {
      line(c, pts.map(pt), '#171d1a', 4)
      line(c, pts.map(pt), '#ffdf88')
    }
    routes(c, pt, ps, true)
    if (box.visible) dot(c, pt(box.position), '#ff7657', 4)
    if (v) {
      const q = pt(v)
      c.save()
      c.translate(q.x, q.y)
      c.rotate(-v.yaw)
      c.fillStyle = '#ffe49c52'
      c.beginPath()
      c.moveTo(0, 0)
      c.arc(0, 0, mapScale * 4, -pi / 2 - 0.48, -pi / 2 + 0.48)
      c.fill()
      c.fillStyle = '#ffe79c'
      c.beginPath()
      c.moveTo(0, -10)
      c.lineTo(-6, 5)
      c.lineTo(6, 5)
      c.fill()
      c.restore()
      if (s.look) line(c, [q, pt(target(s.look, t))], '#f8ebaa', 1, [3, 4])
    }
    drawHandles(c, pt, true)
    drawRecovery(c, pt, true)
    paintStroke(c, pt)
  }
  function coords(e) {
    const b = map.getBoundingClientRect()
    return { x: e.clientX - b.left, y: e.clientY - b.top }
  }
  function ground(p) {
    return {
      x: host.cx + (p.x - map.clientWidth / 2) / mapScale,
      z: host.cz + (p.y - map.clientHeight / 2) / mapScale,
    }
  }
  map.onpointerdown = (e) => {
    if (dubPointer(e, true)) return
    if (job || pause || startStroke(e, true) || dragStart(e, true)) return
    const p = ground(coords(e))
    if (performer()) walkTo(p, e.shiftKey)
    else if (liveShot()) note('用「画路径」安排运镜，或按 WASD 移动')
  }
  map.onpointermove = (e) => {
    hoverDub(e, true)
    if (stroke) ink(e)
    else if (mapDrag) dragMove(e)
  }
  map.onpointerup = () => {
    if (stroke) endStroke()
    else if (mapDrag) endDrag()
  }
  map.onpointercancel = () => {
    stroke = null
    if (mapDrag) endDrag()
    dirty = true
  }
  $('expand').onclick = () => {
    $('navigator').classList.toggle('big')
    dirty = true
  }
  $('collapse').onclick = () => {
    collapsed = true
    ui()
  }
  $('reopen').onclick = () => {
    collapsed = false
    ui()
  }
  function actors(at, hide, preview) {
    if (!preview && !renderTake && mode !== 'act' && source()?.photo) at = 0
    host.sampleScenePlayback(at)
    matchCast()
    const ps = people(at)
    plant.visible = !!stageData().plant.enabled
    box.visible = !!stageData().prop.enabled || !!stageData().holder
    plant.position.copy(
      preview && pick?.i === cast().length + 1
        ? vec(pick.x, 0.65, pick.z)
        : plantPosition(at, preview),
    )
    if (preview && live && actor >= 0 && !isProp()) ps[actor] = actorPose(live)
    if (preview && pick && pick.i < cast().length)
      ps[pick.i] = { ...ps[pick.i], ...pick, lift: 0.57 }
    ps.forEach((p, i) => {
      world.actor(
        at + (cast()[i].idleBias || 0),
        p,
        cast()[i].id === hide,
        i,
        waveTime(preview && actRec && i === actor ? actRec : cast()[i], at),
        i === holderIndex(),
      )
    })
    const n = holderIndex()
    box.position.copy(
      n < 0
        ? preview && pick?.i === cast().length
          ? vec(pick.x, 1, pick.z)
          : giftPosition(at, preview)
        : giftAt(ps[n]),
    )
    box.rotation.y = n < 0 ? 0.2 : ps[n].a
    return ps
  }
  function renderCam(s, v, at, preview = false) {
    const p = vec(v.x, v.y, v.z),
      gaze = renderFocus(s, at)
    camera({ ...v, p })
    const focus = gaze || p.clone().addScaledVector(world.cam.getWorldDirection(vec()), 2.5)
    world.render(focus, s.focusId || s.look, preview)
  }
  function draw() {
    renderFeeds()
    if (!job && onSet() && data.rigs.length) renderMonitor()
    const a = mode === 'act',
      s = tuning?.compare ? tuning.origin : source(),
      hidden = a ? (eye === 'first' ? cast()[actor]?.id : null) : s.hide
    const ps = actors(t, hidden, a)
    let v
    if (scout) {
      v = scout
      renderCam({}, v, t, true)
    } else if (a) {
      const o = actView()
      camera(o)
      world.render(o.focus, 'performer', !job)
    } else {
      v = viewPose()
      renderCam(s, v, t, !job)
    }
    syncFrameAnchor(
      C,
      s,
      v,
      !a &&
        !job &&
        !choice &&
        !placing &&
        !countdown &&
        !pen &&
        !dub &&
        ((tuning && !tuning.compare && !tuning.picking && !running) || onSet()),
    )
    if (job) return
    const c = surface($('paths'))
    stageDots = []
    if (scout && a) {
      for (const pin of $('pins').children) pin.hidden = true
    }
    if (!scout && a && eye === 'top' && c) {
      if (!placing) {
        routes(c, (p) => screen(p), ps, false)
        drawHandles(c, (p) => screen(p), false)
      }
      ps.forEach((p, i) => {
        const b = $('pins').children[i],
          q = screen(p, 1.85 + (p.lift || 0))
        if (!b) return
        b.hidden = q.x < 0 || q.x > C.clientWidth || q.y < 0 || q.y > C.clientHeight
        b.style.left = q.x + 'px'
        b.style.top = Math.max(17, q.y - 20) + 'px'
        if (i === actor || pick?.i === i) {
          const r = screen(p)
          c.beginPath()
          c.ellipse(r.x, r.y, 20, 10, 0, 0, pi * 2)
          c.strokeStyle = pick && !pick.ok ? '#ff7454' : color(i)
          c.lineWidth = 3
          c.stroke()
        }
      })
    }
    if (c && a && eye === 'top') drawRecovery(c, (p) => screen(p), false)
    if (!scout && c && performer() && eye === 'top' && !dub) drawTripod(c)
    if (c) paintStroke(c, (p) => screen(p))
    if (tuning) drawLensMap(ps, v)
    else drawMap(ps, v)
  }
  function capture(s, at) {
    using(s, () => {
      actors(at, s.hide, false)
      renderCam(s, resolve(s, at), at)
    })
    const el = document.createElement('canvas')
    el.width = 192
    el.height = 108
    el.getContext('2d').drawImage(C, 0, 0, 192, 108)
    dirty = true
    return el.toDataURL('image/jpeg', 0.72)
  }
  function resize() {
    if (!world || job) return
    const n = clamp(Math.round((C.clientWidth * devicePixelRatio) / 32), 18, 60)
    world.renderer.setSize(n * 32, n * 18, false)
    dirty = true
  }
  function tick(dt) {
    if (dub) {
      const end = dubPlayback()[1]
      t = Math.min(t + dt, end)
      if (t >= end) {
        running = false
        ui()
      }
      return
    }
    const b = range()[1],
      rate = current()?.rate || 1
    if (t + dt * rate < b) {
      t += dt * rate
      return
    }
    if (sequence && clip < data.clips.length - 1) {
      const rest = dt - (b - t) / rate
      openClip(clip + 1, false)
      if (!job) ui()
      if (rest > 0) tick(rest)
    } else {
      t = b
      running = sequence = false
      if (!job) ui()
    }
  }
  function loop(now) {
    if (!host.alive()) return
    if (host.needsRender()) dirty = true
    if (job) return
    let elapsed = last ? Math.max(0, (now - last) / 1000) : 0
    last = now
    // Background timers may arrive in batches. Integrate the recorded path
    // in small steps, then present once, without replaying stale GPU frames.
    while (releaseFrames && elapsed > 0.1) {
      step(1 / TAKE_FPS)
      elapsed -= 1 / TAKE_FPS
    }
    if (elapsed > 0) step(elapsed)
    present()
  }
  function step(elapsed) {
    const dt = Math.min(0.1, elapsed)
    if (!scout && live && !pause && !pick) walk(dt)
    if (session && performer() && !pause && !actRec) {
      t += dt
      dirty = true
    }
    if (running) {
      dirty = true
      if (cutting) runCuts(Math.min(0.25, elapsed))
      else tick(dt)
    }
    if (scout) {
      const x = axis('d', 'a'),
        z = axis('w', 's'),
        y = axis('e', 'q')
      if (x || y || z) {
        const move = levelFlight(vec(), scout.yaw, z, x, y)
          .normalize()
          .multiplyScalar(dt * (keys.has('shift') ? 8 : keys.has('alt') ? 1 : 3.4))
        scout.x += move.x
        scout.y = clamp(scout.y + move.y, 0.1, 180)
        scout.z += move.z
        clearTargetHover()
        dirty = true
      }
    } else if (tuning) driveTune(dt)
    else if (!job && !countdown) flyStep(dt)
    if (record && !pause) {
      t += dt
      if (record.guided) record.base = Object.assign(baseAt(shot, t), record.framing)
      if (t - record.samples.at(-1).t >= 0.025) log()
      dirty = true
    }
    if (session) sampleRigs()
  }
  function present() {
    if (dirty) {
      draw()
      if (hoveredObject) {
        pendingOutline = hoveredObject
        outlineTries = 0
      }
      clock()
      dirty = false
    }
    if (pendingHover) updateTargetHover()
    if (pendingOutline && (world.hover(pendingOutline) || ++outlineTries >= 4))
      pendingOutline = null
  }
  function endMovie(cancel) {
    if (!job) return
    const j = job
    job = null
    if (cancel) j.writer?.cancel()
    $('progress').close()
    ;({ t, clip, lo, hi } = j.restore)
    running = sequence = false
    resize()
    ui()
  }
  $('stop').onclick = () => endMovie(true)
  $('progress').oncancel = () => endMovie(true)
  $('export').onclick = async () => {
    if (job) return
    if (mode === 'edit' && !data.clips.length) return note('请先加入一个片段')
    stop()
    const duration = mode === 'edit' ? sum() : shot.b - shot.a
    const j = { restore: { t, clip, lo, hi } }
    job = j
    syncCapture()
    const progress = $('progress').querySelector('progress')
    progress.value = 0
    $('progress').showModal()
    try {
      const writer = await host.createTakeWriter({
        width: 1280,
        height: 720,
        view: 'original',
        name: mode === 'edit' ? '成片' : shot.name || '镜头',
      })
      if (job !== j) {
        writer.cancel()
        return
      }
      j.writer = writer
      if (mode === 'edit') {
        openClip(0, false)
        sequence = true
      } else t = shot.a
      world.renderer.setSize(1280, 720, false)
      const total = Math.max(1, Math.round(duration * TAKE_FPS))
      for (let i = 0; i < total; i++) {
        if (job !== j) return
        if (i) tick(1 / TAKE_FPS)
        draw()
        await writer.add(C)
        progress.value = (i + 1) / total
        if (i % 4 === 0) {
          if (window.scheduler?.yield) await window.scheduler.yield()
          else await new Promise((resolve) => setTimeout(resolve, 0))
        }
      }
      if (job !== j) return
      await writer.finish()
      endMovie(false)
    } catch (e) {
      if (job === j) {
        console.error(e)
        endMovie(true)
        note('导出失败，请检查浏览器 H.264 编码支持')
      }
    }
  }
  // A temporary take keeps its source immutable. Only confirmation creates an undo step.
  let dub = null,
    boxDrag = null
  const secs = (v) => Math.max(0, v).toFixed(2) + ' 秒'
  const startLimit = 0.1
  const poseAt = (s, at) => pathKey(s.frames ? samplePerformance(s, at) : baseAt(s, at), at)
  function worldAt(s, at, v) {
    if (s.frames) {
      const p = v || poseAt(s, at)
      return { ...p, t: at, y: p.y + groundY(p.x, p.z) }
    }
    return { ...resolve(s, at, v), t: at }
  }
  function assignDub(s) {
    if (mode === 'film') shot = s
    else if (mode === 'edit') current().shot = s
    else if (s.id === 'gift') stageData().prop = s
    else if (s.id === 'pot') stageData().plant = s
    else stageData().actors[actor] = s
  }
  function routeBounds() {
    if (!lane() || (mode === 'edit' && !current())) return null
    const [a, b] = laneRange()
    return b - a >= startLimit ? [a, b] : null
  }
  function openDub(select = false) {
    const span = routeBounds()
    if (!span || busy()) return
    const [left, right] = span,
      origin = t
    const at = t > right - startLimit ? left : Math.max(left, t)
    stop()
    const s = lane()
    dub = {
      phase: 'select',
      left,
      right,
      origin,
      original: s,
      span: data.duration,
      oldLo: lo,
      oldHi: hi,
      wasCollapsed: collapsed,
      big: $('navigator').classList.contains('big'),
      a: at,
      b: right,
      real: false,
      limited: select,
      hover: null,
      historyPath: [],
    }
    $('writeSaved').checked = false
    collapsed = false
    t = at
    if (select) {
      dub.b = Math.min(right, at + Math.max(0.4, (right - left) * 0.4))
      rebuildGhost()
      ui()
    } else beginDub()
  }
  function rebuildGhost() {
    const d = dub,
      src = d.original
    const times = new Set([
      d.a,
      d.b,
      d.right,
      ...src.keys.filter((k) => k.t > d.a && k.t < d.right).map((k) => k.t),
    ])
    const steps = Math.min(840, Math.max(145, Math.ceil((d.right - d.a) * 22)))
    for (let i = 1; i < steps; i++) times.add(mix(d.a, d.right, i / steps))
    d.historyPath = [...times].sort((a, b) => a - b).map((at) => worldAt(src, at))
    d.hover = null
  }
  function cleanTake() {
    actRec = record = live = null
    boxDrag = null
    stop()
  }
  function restoreSource() {
    cleanTake()
    assignDub(dub.original)
    lo = dub.oldLo
    hi = dub.oldHi
    if (current()) current().b = dub.oldHi
    data.duration = dub.span
  }
  function beginDub(draw = false) {
    const d = dub
    restoreSource()
    d.phase = 'take'
    d.drawing = draw
    d.redrawn = null
    d.started = false
    d.kind = 'replace'
    d.hover = null
    d.alt = false
    d.candidate = null
    t = d.a
    rebuildGhost()
    collapsed = false
    pause = true
    if (performer()) {
      live = { ...sampleTrack(d.original, t) }
      actRec = { start: t, frames: [{ ...live, t }], waves: d.original.waves.filter((w) => w < t) }
    } else {
      record = { start: t, base: baseAt(d.original, t), samples: [], guided: false }
      log()
    }
    pen = draw
    ui()
  }
  function redrawPart(targets) {
    const d = dub,
      s = d.original,
      act = performer(),
      origin = poseAt(s, d.a)
    let prev = worldAt(s, d.a),
      at = d.a
    const batch = []
    for (const q of targets) {
      const length = spatial(prev, q)
      if (length < 0.015) continue
      at += length / (act ? 1.5 : 2.6)
      const yaw = act && !isProp() ? Math.atan2(q.x - prev.x, q.z - prev.z) : origin.yaw
      const v = act ? q : relative(s, { ...resolve(s, at, origin), x: q.x, z: q.z }, at)
      batch.push({ ...origin, x: v.x, z: v.z, yaw, t: at })
      prev = q
    }
    if (!batch.length) return note('请再画远一点')
    d.redrawn = batch
    finishDub(d.b)
    d.redrawn = null
  }
  function startDubTime() {
    if (dub?.phase !== 'take' || dub.started) return
    dub.started = true
    dub.drawing = false
    pause = false
    ui()
  }
  function dubToggle() {
    const d = dub
    if (d.phase === 'take') {
      if (!d.started) return startDubTime()
      pause = !pause
      keys.clear()
      ui()
      return
    }
    if (d.phase === 'pick') {
      d.phase = 'take'
      d.hover = null
      pause = false
      d.started = true
      ui()
      return
    }
    if (running) running = false
    else {
      const [a, b] = dubPlayback()
      if (t >= b - 0.01 || t < a) t = a
      running = true
    }
    ui()
  }
  function dubPlayback() {
    const d = dub
    if (d.phase === 'select') return [d.a, d.b]
    return [Math.max(d.left, d.a - 0.48), d.right + (d.alt ? 0 : d.delta)]
  }
  function leaveDub(keep = false) {
    const d = dub
    if (!d) return
    const write =
      keep && mode === 'film' && $('writeSaved').checked && data.shots.some((s) => s.id === opened)
    restoreSource()
    t = d.origin
    collapsed = d.wasCollapsed
    $('navigator').classList.toggle('big', d.big)
    dub = null
    if (keep) {
      remember()
      const v = d.candidate
      assignDub(v)
      t = d.a
      if (current()) {
        current().b = d.oldHi + d.delta
        hi = current().b
        lo = current().a
        current().cover = capture(v, t)
      } else if (mode === 'film') {
        if (write) {
          v.take = archive()
          v.image = capture(v, v.a)
          data.shots[data.shots.findIndex((s) => s.id === opened)] = copy(v)
        }
        data.draft = { shot: copy(v), opened, t }
      }
      recalc()
      save()
    }
    ui()
    note(
      !keep
        ? '本次接管已放弃，原路径保留'
        : mode === 'film' && !write
          ? '已更新当前取景，可另存镜头'
          : '已替换选段 · 可撤销',
    )
  }
  // Keep endpoint slopes of the original cubic on untouched sections. Normalized
  // slopes also survive a subsequent time stretch of the complete path.
  function splitShape(s, t0, t1, pose = (at) => baseAt(s, at)) {
    const a = pose(t0),
      b = pose(t1),
      l = pose(mix(t0, t1, 1 / 3)),
      r = pose(mix(t0, t1, 2 / 3))
    const shape = {}
    for (const f of fields) {
      const diff = (x) => (f === 'yaw' ? delta(a[f], x[f]) : x[f] - a[f]),
        v = diff(b)
      if (Math.abs(v) < 1e-8) {
        const p = diff(l),
          q = diff(r)
        if (Math.abs(p) + Math.abs(q) > 1e-8) {
          shape.absolute ??= {}
          shape.absolute[f] = [9 * p - 4.5 * q + v, 4.5 * p - 9 * q + v]
        }
        continue
      }
      const p = diff(l) / v,
        q = diff(r) / v
      shape[f] = [9 * p - 4.5 * q + 1, 9 * (1 - q) - 4.5 * (1 - p) + 1]
    }
    return shape
  }
  function spliceMotion(d, seconds) {
    const old = d.original,
      out = copy(old),
      { a, b } = d,
      shift = seconds - (b - a),
      end = b + shift
    const rate = seconds / d.rawLength
    const clocks = (k) => (k < a ? k : k > b ? k + shift : a + ((k - a) * seconds) / (b - a))
    const front = old.keys.filter((k) => k.t < a - 1e-6).map((v) => copy(v))
    const tail = old.keys.filter((k) => k.t > b + 1e-6).map((k) => ({ ...k, t: k.t + shift }))
    const middle = d.samples.map((k) => pathKey(k, a + (k.t - a) * rate))
    middle[0] = poseAt(old, a)
    middle.at(-1).t = end
    if (d.kind !== 'tail') middle[middle.length - 1] = { ...poseAt(old, b), t: end }
    if (old.frames) {
      for (const k of front) k.yaw = samplePerformance(old, k.t).a
      for (const k of tail) k.yaw = samplePerformance(old, k.t - shift).a
      const piece = { keys: middle, soft: old.soft, id: old.id, manual: true }
      if (d.kind !== 'rate' && !bake(piece)) {
        if (!d.full) return null
        piece.keys = d.full.map((k) => pathKey(k, a + (k.t - a) * rate))
        piece.soft = false
        if (!bake(piece)) return null
        middle.splice(0, middle.length, ...piece.keys)
      }
      const first = samplePerformance(old, a),
        last = samplePerformance(old, b)
      const mid =
        d.kind === 'rate'
          ? [
              { ...first, t: a },
              ...old.frames
                .filter((k) => k.t > a && k.t < b)
                .map((k) => ({ ...k, t: clocks(k.t), speed: k.speed / rate })),
              { ...last, t: end },
            ]
          : piece.frames.map((p) => ({ ...p, stride: p.stride + first.stride }))
      const advance = mid.at(-1).stride - last.stride
      mid[0].speed = first.speed
      if (d.kind !== 'tail') mid.at(-1).speed = last.speed
      out.frames = [
        ...old.frames.filter((v) => v.t < a - 1e-6).map((v) => copy(v)),
        ...mid,
        ...old.frames
          .filter((v) => v.t > b + 1e-6)
          .map((v) => ({ ...v, t: v.t + shift, stride: v.stride + advance })),
      ]
      out.duration = old.duration + shift
      out.manual = true
      out.waves = [
        ...old.waves.filter((w) => w < a),
        ...d.waves.map((w) => a + (w - a) * rate),
        ...old.waves.filter((w) => w >= b).map((w) => w + shift),
      ]
      if (!piece.soft)
        for (let i = 0; i < middle.length - 1; i++) middle[i].shape = { linear: true }
    } else {
      out.b = old.b + shift
      out.explicit = true
      if (Math.abs(shift) > 1e-6) out.fit = false
      if (old.orbit) {
        const breaks = [
          ...new Set([old.a, a, b, old.b, ...(old.turns || []).map((k) => k.t)]),
        ].sort((x, y) => x - y)
        out.turns = breaks.map((at) => ({ t: clocks(at), angle: orbit(old, at) }))
      }
      if (old.raw)
        out.raw = [
          ...old.raw.filter((k) => k.t < a),
          ...middle.map((v) => copy(v)),
          ...old.raw.filter((k) => k.t > b).map((k) => ({ ...k, t: k.t + shift })),
        ]
    }
    out.keys = [...front, ...middle, ...tail]
    if (old.soft) {
      for (let i = 0; i < out.keys.length - 1; i++) {
        const l = out.keys[i],
          r = out.keys[i + 1]
        if (r.t <= a + 1e-6) l.shape = splitShape(old, l.t, r.t)
        else if (l.t >= end - 1e-6) l.shape = splitShape(old, l.t - shift, r.t - shift)
        else if (d.kind === 'rate')
          l.shape = splitShape(old, a + (l.t - a) / rate, a + (r.t - a) / rate)
      }
    }
    return out
  }
  // Join a new take to the old pose. A person navigates around fixed obstacles;
  // camera and prop movement remain unrestricted.
  function bridge(points, b) {
    const a = points.at(-1),
      goal = poseAt(dub.original, b),
      human = performer() && !isProp()
    const path = human ? navigate(a, goal) : [goal]
    if (!path.length) return false
    let last = a,
      total = 0
    for (const q of path) {
      total += spatial(last, q)
      last = q
    }
    const seconds = Math.max(
      0.14,
      total / (performer() ? 1.5 : 3.2),
      Math.abs(goal.y - a.y) / 2.8,
      Math.abs(delta(a.yaw, goal.yaw)) / 3.6,
      Math.abs(a.pitch - goal.pitch) / 2,
      Math.abs(a.f - goal.f) / 45,
    )
    let length = 0
    last = a
    for (const [i, q] of path.entries()) {
      length += spatial(last, q)
      last = q
      const u = i === path.length - 1 ? 1 : length / (total || 1)
      const key = { ...blend(a, goal, u), x: q.x, z: q.z, t: a.t + seconds * u }
      if (human && u < 1) key.yaw = Math.atan2(path[i + 1].x - q.x, path[i + 1].z - q.z)
      if (key.t - points.at(-1).t > 0.00001) points.push(key)
    }
    return true
  }
  function finishDub(b, kind = 'replace') {
    const d = dub
    if (!d || !['take', 'pick', 'select'].includes(d.phase)) return
    b = clamp(b, d.a, d.right)
    if (b - d.a < 0.0999) return note('请在接管点之后选一个更远的位置')
    const a = d.a,
      points = [poseAt(d.original, a)]
    let waves = []
    if (kind === 'rate') {
      for (const k of d.original.keys) if (k.t > a && k.t < b) points.push(poseAt(d.original, k.t))
      points.push(poseAt(d.original, b))
      waves = (d.original.waves || []).filter((w) => w >= a && w < b)
      d.wanted = +$('rateSec').value
      if (d.wanted < 0.1 || !Number.isFinite(d.wanted)) return note('请填写至少 0.1 秒的时长')
    } else {
      if (d.redrawn) points.push(...d.redrawn)
      else if (actRec || record) {
        const takes = actRec ? actRec.frames : record.samples
        for (const p of takes) if (p.t > a + 0.002 && p.t < t - 0.002) points.push(pathKey(p, p.t))
        if (t > a + 0.003) points.push(pathKey(actRec ? live : record.base, t))
        waves = actRec ? actRec.waves.filter((w) => w >= a) : []
      }
      if (kind === 'tail') {
        if (t - a < 0.1) return note('请先操作一段时间')
      } else if (!bridge(points, b)) return note('无法走到这个接回点，请另选一处')
    }
    d.b = b
    d.kind = kind
    d.full = points
    d.waves = waves
    d.samples = kind === 'rate' ? points : simplify(points)
    d.rawLength = points.at(-1).t - a
    if (d.rawLength <= 0.001) return note('这段动作太短，请重新选择')
    const length = decodeLength(d)
    const result = spliceMotion(d, length)
    if (!result) return note('连接段无法通行，请换一个接回点')
    d.candidate = result
    d.delta = length - (b - a)
    d.phase = 'review'
    d.hover = null
    d.alt = false
    rebuildGhost()
    showVersion(false)
  }
  function decodeLength(d) {
    return d.kind === 'rate' ? d.wanted : d.kind === 'tail' || d.real ? d.rawLength : d.b - d.a
  }
  function chooseTime(real) {
    const d = dub
    if (d.real === real) return
    d.real = real
    if (d.phase === 'review') {
      const length = decodeLength(d),
        v = spliceMotion(d, length)
      if (!v) {
        d.real = !real
        return note('这段路径无法通行')
      }
      d.candidate = v
      d.delta = length - (d.b - d.a)
      showVersion(false)
    } else ui()
  }
  function showVersion(original) {
    const d = dub
    restoreSource()
    d.alt = original
    if (!original) {
      assignDub(d.candidate)
      if (current()) {
        hi = d.oldHi + d.delta
        current().b = hi
      }
      data.duration = Math.max(d.span, d.right + d.delta)
    } else if (current()) current().b = d.oldHi
    t = dubPlayback()[0]
    running = true
    ui()
  }
  function changeInterval(a, b) {
    const d = dub
    if (d?.phase !== 'select') return
    d.a = clamp(a, d.left, d.right - startLimit)
    d.b = clamp(b, d.a + startLimit, d.right)
    running = false
    t = d.a
    rebuildGhost()
    selectionUI()
    clock()
    dirty = true
  }
  function selectionUI() {
    const d = dub
    $('patchIn').value = +d.a.toFixed(3)
    $('patchOut').value = +d.b.toFixed(3)
    $('rateSec').value = +(d.b - d.a).toFixed(3)
    txt('dubOwner', dubName() + ' · ' + secs(d.b - d.a))
  }
  function atPointer(e) {
    const r = $('scrub').getBoundingClientRect(),
      [a, b] = bounds()
    return clamp(
      mix(a, b, (e.clientX - r.left) / r.width),
      dub.left,
      dub.phase === 'review' ? dubPlayback()[1] : dub.right,
    )
  }
  function markPart(e) {
    const d = dub,
      x = atPointer(e)
    if (d.phase === 'review') {
      running = false
      t = clamp(x, ...dubPlayback())
      $('scrub').setPointerCapture(e.pointerId)
      boxDrag = { kind: 'review' }
      ui()
      return
    }
    if (d.phase !== 'select') {
      finishDub(x)
      return
    }
    $('scrub').setPointerCapture(e.pointerId)
    const kind = e.target.dataset.bound || 'box'
    boxDrag = { kind, origin: x, a: d.a, b: d.b, x: e.clientX }
    if (kind === 'box') changeInterval(x, x + startLimit)
  }
  function adjustPart(e) {
    const { kind, origin, a, b, x } = boxDrag
    const v = atPointer(e)
    if (kind === 'review') {
      t = clamp(v, ...dubPlayback())
      dirty = true
      clock()
      return
    }
    if (kind === 'slide') {
      const shift = clamp(v - origin, dub.left - a, dub.right - b)
      changeInterval(a + shift, b + shift)
    } else if (kind === 'a') changeInterval(Math.min(v, b - startLimit), b)
    else if (kind === 'b') changeInterval(a, Math.max(v, a + startLimit))
    else if (Math.abs(e.clientX - x) > 1) changeInterval(Math.min(origin, v), Math.max(origin, v))
    if (kind === 'b' || (kind === 'box' && v > origin)) t = dub.b
  }
  function dubName() {
    return performer() ? who().name : current() ? '片段 ' + (clip + 1) : shot.name || '当前取景'
  }
  function dubUI() {
    const d = dub,
      available = !d && !busy() && !pen && !choice && !placing && !sequence && !!routeBounds()
    document.body.classList.toggle('dubbing', !!d)
    show('takes', available)
    show('punch', d)
    show('region', d)
    show('backDub', false)
    if (!d) return
    const select = d.phase === 'select',
      take = d.phase === 'take',
      pick = d.phase === 'pick',
      review = d.phase === 'review',
      rec = take || pick
    for (const id of [
      'tools',
      'actors',
      'camera',
      'library',
      'trim',
      'assembly',
      'desk',
      'resume',
      'export',
      'keyTools',
      'timing',
      'record',
      'save',
      'back',
      'cancel',
      'overview',
      'guide',
      'liveStrip',
    ])
      show(id, false)
    show('selectBox', select)
    show('controlBox', rec)
    show('reviewBox', review)
    show('policy', !review || d.kind === 'replace')
    show('backDub', review || select)
    show('play', true)
    $('play').disabled = false
    $('keepTime').classList.toggle('on', !d.real)
    $('realTime').classList.toggle('on', d.real)
    $('region').classList.toggle('selecting', select)
    $('region').classList.toggle('updated', review && !d.alt)
    txt('dubTitle', select ? '选段重录' : pick ? '选择接回点' : take ? '手动接管' : '检查接回效果')
    txt(
      'dubOwner',
      dubName() + ' · ' + fmt(d.a) + ' → ' + (d.limited || review ? fmt(d.b) : '待选接回点'),
    )
    if (select) selectionUI()
    $('badge').classList.toggle('live', take && !pause)
    txt(
      'badge',
      select
        ? '选择替换范围'
        : review
          ? d.alt
            ? '原版预览'
            : '新版预览'
          : pick
            ? '点击原路径接回'
            : !d.started
              ? '操作后开始计时'
              : pause
                ? '接管已暂停'
                : '正在接管',
    )
    txt('mapName', rec ? '点虚线接回' : select ? '查看选段' : '路线对比')
    const playing = rec ? !pause : running
    label(
      'play',
      playing ? 'Pause' : 'Play',
      playing
        ? '暂停'
        : review
          ? '播放对比'
          : select
            ? '预演选段'
            : !d.started
              ? '开始计时'
              : '继续接管',
    )
    if (rec) {
      show('toolsDub', take)
      show('waveDub', performer() && !isProp())
      show('faceDub', performer() && !isProp() && cast().length > 1)
      $('drawDub').classList.toggle('on', pen)
      txt('drawDub', pen ? '结束画线' : '画路径')
      show('joinEnd', d.limited || pick)
      txt('joinEnd', d.limited ? '接回选段终点 · ' + fmt(d.b) : '接回原终点 · ' + fmt(d.right))
      txt('joinPick', pick ? '返回接管' : d.limited ? '另选接回点' : '选择接回点')
      show('finishTail', !d.limited && take)
      txt(
        'helpDub',
        pick
          ? '已暂停。点金色虚线或时间轴，选择从哪里接着走。'
          : pen && d.drawing
            ? '画一段新路径，松手后自动接回选段终点并预览。'
            : pen
              ? '按住画线，松手后开始移动。可用 WASD 接手。'
              : 'WASD、点击地面或画路径都可以。点金色虚线接回，也可直接点时间轴。',
      )
    }
    if (review) {
      $('oldDub').classList.toggle('on', d.alt)
      $('newDub').classList.toggle('on', !d.alt)
      $('keepDub').disabled = d.alt
      txt('keepDub', d.alt ? '切回新版后确认' : '确认替换')
      txt('durations', '原段 ' + secs(d.b - d.a) + ' → 新段 ' + secs(d.b - d.a + d.delta))
      txt(
        'changeText',
        (d.kind === 'replace' ? '实录含接回 ' + secs(d.rawLength) + '。' : '') +
          (d.kind === 'tail'
            ? '接管之后的原路线会被替换。'
            : Math.abs(d.delta) < 0.001
              ? '后续时间不变。'
              : '后续' +
                (performer() ? '动作' : '运镜') +
                (d.delta > 0 ? '推迟 ' : '提前 ') +
                secs(Math.abs(d.delta)) +
                '。'),
      )
      show('syncSaved', mode === 'film' && data.shots.some((s) => s.id === opened))
    }
    txt(
      'impact',
      performer()
        ? '仅修改当前对象。其他演员与成片切点保持原时间。'
        : current()
          ? '仅修改当前片段。保留实际速度时，片段长度随之变化。'
          : '默认修改当前取景，确认后可另存镜头。已剪片段保持独立。',
    )
    txt(
      'hint',
      select
        ? '拖动框选 · 拖动两端改范围 · 拖动 ↔ 平移'
        : review
          ? '可切换原版和新版预览 · 确认前可随时放弃'
          : pick
            ? '点击金色虚线或时间轴接回 · 空格返回接管'
            : pen && d.drawing
              ? '按住绘制替换路线 · 松手接回并预览'
              : pen
                ? '按住绘制替换路线 · 松开执行 · 空格暂停'
                : '点金色虚线或时间轴接回 · 空格暂停 · Esc 放弃',
    )
  }
  function dubClock() {
    const d = dub
    if (!d) return
    const review = d.phase === 'review',
      taking = d.phase === 'take' || d.phase === 'pick'
    const b = review && !d.alt ? d.b + d.delta : d.b
    const x = parseFloat(pct(d.a)),
      y = parseFloat(pct(b)),
      el = $('region')
    el.style.left = x + '%'
    el.style.width = Math.max(0, y - x) + '%'
    if (performer()) {
      const i = lanes().indexOf(who()),
        h = 100 / lanes().length
      el.style.top = 'calc(' + i * h + '% - 2px)'
      el.style.bottom = 'calc(' + (100 - (i + 1) * h) + '% - 2px)'
    } else el.style.top = el.style.bottom = '-3px'
    if (taking) {
      txt('elapsedDub', '已接管 ' + secs(t - d.a))
      txt('clock', fmt(t) + ' · ' + (pause ? '暂停' : '录制中'))
    }
  }
  $('takeover').onclick = () => openDub()
  $('pickRange').onclick = () => openDub(true)
  $('dropDub').onclick = () => leaveDub()
  $('patchIn').onchange = (e) => changeInterval(+e.target.value, dub.b)
  $('patchOut').onchange = (e) => changeInterval(dub.a, +e.target.value)
  $('beginPart').onclick = () => beginDub()
  $('redraw').onclick = () => beginDub(true)
  $('cutAcross').onclick = () => finishDub(dub.b)
  $('speedOnly').onclick = () => finishDub(dub.b, 'rate')
  $('keepTime').onclick = () => chooseTime(false)
  $('realTime').onclick = () => chooseTime(true)
  $('drawDub').onclick = () => {
    pen = !pen
    stroke = null
    ui()
  }
  $('waveDub').onclick = () => {
    startDubTime()
    $('wave').click()
  }
  $('faceDub').onclick = () => {
    startDubTime()
    $('face').click()
  }
  $('joinPick').onclick = () => {
    if (dub.phase === 'pick') return dubToggle()
    dub.phase = 'pick'
    pause = true
    keys.clear()
    pen = false
    stroke = gesture = null
    collapsed = false
    ui()
  }
  $('joinEnd').onclick = () => finishDub(dub.b)
  $('finishTail').onclick = () => finishDub(dub.right, 'tail')
  $('againDub').onclick = () => beginDub()
  $('newDub').onclick = () => showVersion(false)
  $('oldDub').onclick = () => showVersion(true)
  $('keepDub').onclick = () => leaveDub(true)
  $('backDub').onclick = () => {
    running = false
    t = dubPlayback()[0]
    ui()
  }
  // Project onto the visible polyline instead of snapping to the nearest authored key.
  function nearestReturn(e, mini) {
    const d = dub
    if (!d || !['take', 'pick'].includes(d.phase) || (!mini && (!performer() || eye !== 'top')))
      return null
    const el = mini ? map : C,
      r = el.getBoundingClientRect(),
      pt = mini ? mapPoint : (v) => screen(v)
    const px = e.clientX - r.left,
      py = e.clientY - r.top
    const path = d.historyPath
    const fixed = pt(worldAt(d.original, d.b))
    if (Math.hypot(fixed.x - px, fixed.y - py) < 3) return d.b
    let best = null,
      dist = mini ? 10 : 13
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1],
        b = path[i],
        p = pt(a),
        q = pt(b),
        dx = q.x - p.x,
        dy = q.y - p.y
      const u = clamp(((px - p.x) * dx + (py - p.y) * dy) / (dx * dx + dy * dy || 1), 0, 1)
      const v = Math.hypot(p.x + dx * u - px, p.y + dy * u - py),
        at = mix(a.t, b.t, u)
      if (
        at < d.a + 0.1 ||
        v > dist ||
        (best != null && Math.abs(v - dist) < 0.001 && Math.abs(best - d.b) < Math.abs(at - d.b))
      )
        continue
      best = at
      dist = v
    }
    return best
  }
  function dubPointer(e, mini) {
    if (!dub) return false
    const d = dub
    if (d.phase === 'review' || d.phase === 'select') return true
    if (!pen && e.button === 0) {
      const at = nearestReturn(e, mini)
      if (at != null && (d.phase === 'pick' || d.started)) {
        finishDub(at)
        return true
      }
    }
    if (d.phase === 'pick') {
      note('请点原路径的金色虚线，或点击时间轴')
      return true
    }
    if (!d.started) {
      if (pen) {
        pause = false
        const started = startStroke(e, mini)
        pause = true
        return started
      }
      startDubTime()
    }
    return false
  }
  function hoverDub(e, mini) {
    if (!dub || pen || gesture || stroke || !['take', 'pick'].includes(dub.phase)) return
    dub.hover = nearestReturn(e, mini)
    dirty = true
  }
  for (const el of [map, C])
    el.addEventListener('pointerleave', () => {
      if (dub) {
        dub.hover = null
        dirty = true
      }
    })
  function drawRecovery(c, pt, mini) {
    if (!dub) return
    const d = dub,
      src = d.original
    if (d.phase === 'review' && d.alt) return
    const rec = d.phase === 'pick' || d.phase === 'take',
      n = mini ? 5 : 6
    const old = d.historyPath.filter((k) => rec || k.t <= d.b)
    const path = old.map(pt)
    line(c, path, '#131b20bf', 5)
    line(c, path, '#ffca68', 2.8, [6, 5])
    let fresh = []
    if (rec) {
      fresh = (actRec ? actRec.frames : record.samples).map((k) =>
        pt(worldAt(src, k.t, pathKey(k, k.t))),
      )
      fresh.push(pt(performer() ? live : viewPose()))
    } else if (d.phase === 'review') {
      fresh = Array.from({ length: 121 }, (_, i) =>
        pt(worldAt(d.candidate, mix(d.a, d.b + d.delta, i / 120))),
      )
    }
    if (fresh.length > 1) {
      line(c, fresh, '#132223c0', 5)
      line(c, fresh, '#5bf9d2', 2.8)
    }
    dot(c, path[0], '#65e1c2', n + 1, mini ? '' : '起')
    const end = d.hover ?? d.b,
      p = worldAt(src, end),
      q = pt(p)
    dot(c, q, '#ffcf78', n + 2, mini ? '' : '接')
    if (d.hover != null || d.phase === 'pick') {
      c.save()
      c.translate(q.x, q.y)
      c.rotate(-p.yaw)
      const v = src.frames ? 1 : -1
      line(
        c,
        [
          { x: -4, y: 12 * v },
          { x: 0, y: 18 * v },
          { x: 4, y: 12 * v },
        ],
        '#ffdf9e',
        2,
      )
      c.restore()
      const x = clamp(q.x, 40, c.canvas.width / 2 - 40),
        y = clamp(q.y - 24, 12, c.canvas.height / 2 - 12)
      c.fillStyle = '#151c1ff2'
      c.fillRect(x - 39, y - 11, 78, 22)
      c.fillStyle = '#ffe2a3'
      c.fillText('接回 ' + fmt(end), x, y)
    }
  }

  // Keep one editable scene and immutable performance snapshots shared by the saved angles.
  let simple = true,
    watching = false,
    dataTag = '',
    useDraft = false,
    renderTake = null,
    castTag = '',
    tileKey = ''
  let clipTools = false
  function matchesSaved() {
    const saved = data.shots.find((s) => s.id === opened)
    return (
      saved &&
      JSON.stringify(shot) === JSON.stringify(saved) &&
      JSON.stringify(snapshot()) === JSON.stringify(data.takes[saved.take])
    )
  }
  function inReview() {
    return mode === 'film' && simple && watching && !record && !dub
  }
  function stageData() {
    if (renderTake) return renderTake
    if (mode === 'edit') return data.takes[source()?.take] || data
    return data
  }
  let renderColor = null
  function using(s, fn) {
    const prev = renderTake,
      prior = renderColor
    renderColor = s.wash ?? white
    renderTake = data.takes[s.take] || data
    try {
      return fn()
    } finally {
      renderTake = prev
      renderColor = prior
    }
  }
  function matchCast() {
    const paletteMode = renderColor ?? (mode === 'edit' ? (source()?.wash ?? white) : white)
    const k =
      cast()
        .map((a) => a.style)
        .join(',') +
      '-' +
      paletteMode
    if (k !== castTag) {
      world.castFor(cast(), paletteMode)
      castTag = k
    }
  }
  function snapshot() {
    return {
      actors: data.actors,
      prop: data.prop,
      plant: data.plant,
      holder: data.holder,
      minimum: data.minimum,
    }
  }
  function archive(v = snapshot()) {
    const src = JSON.stringify(v)
    for (const [uid, take] of Object.entries(data.takes))
      if (JSON.stringify(take) === src) return uid
    const key = id()
    data.takes[key] = copy(v)
    return key
  }
  function wideShot() {
    return fresh(host.start)
  }
  function setDraft(s, at, tag) {
    actor = -1
    clip = -1
    choice = ''
    material = null
    editing = null
    selectedSubject = s.follow || data.actors[0]?.id || ''
    shot = s
    opened = s.id || null
    canResume = false
    t = at
    collapsed = simple
    dataTag = tag
    recalc()
    world.castFor(cast(), white)
    castTag = ''
    data.draft = { shot: copy(s), opened, t }
  }
  function loadMaterial(s, play = true) {
    if (busy()) return
    if (!inReview() && mode !== 'edit') stashSet()
    stop()
    mode = 'film'
    parked = null
    mountView = false
    simple = true
    Object.assign(data, copy(data.takes[s.take]))
    if (typeof s.wash === 'boolean') {
      white = s.wash
      world.clay(white)
    }
    watching = simple
    setDraft(copy(s), s.a, '')
    running = play && !s.photo
    ui()
  }
  function park(track, at) {
    const p = sampleTrack(track, at)
    const waves = track.waves.filter((w) => w <= at && w > at - 1.6).map((w) => w - at)
    const v = {
      ...track,
      idleBias: (track.idleBias || 0) + at,
      waves,
      keys: [pathKey(p, 0)],
      manual: false,
      explicit: false,
      frames: [{ ...p, t: 0 }],
      duration: 0,
    }
    return v
  }
  function startTake(kind) {
    if (busy()) return
    const base = data.shots.find((s) => s.id === opened)
    if (!base && kind !== 'new') return
    const pausedAt = kind === 'angle' && !running && t > base.a && t < base.b ? t : null
    stop()
    remember()
    watching = false
    simple = true
    mode = 'film'
    mountView = false
    parked = null
    returnState = null
    let s, tag
    focused = null
    if (kind !== 'new' && data.rigs.length) {
      data.standby = data.rigs
      data.rigs = []
    }
    if (kind === 'new') {
      const view = resolve(shot, t)
      data.actors = data.actors.map((a) => park(a, t))
      data.prop = park(data.prop, t)
      data.plant = park(data.plant, t)
      data.minimum = 0
      data.duration = 5
      s = fresh(view)
      tag = '重新走位'
    } else {
      Object.assign(data, copy(data.takes[base.take]))
      const next = kind === 'continue',
        at = next ? base.b : base.a,
        v = resolve(base, at)
      if (next) {
        data.actors = data.actors.map((a) => park(a, at))
        data.prop = park(data.prop, at)
        data.plant = park(data.plant, at)
        data.minimum = 0
        data.duration = 5
      }
      s = fresh(v, base.hide)
      if (next) {
        Object.assign(s, {
          follow: base.follow,
          look: base.look,
          local: base.local,
          rig: base.orbit ? '' : base.rig,
          mode: base.follow ? 'follow' : 'free',
        })
        s.keys = [relative(s, v, 0)]
      } else {
        s.a = base.a
        s.b = base.b
        s.keys[0].t = s.a
      }
      tag = (next ? '接续 ' : '换角度 · ') + base.name
    }
    setDraft(s, pausedAt ?? s.a, tag)
    resetAfter = pausedAt != null
    if (kind === 'angle') selectedSubject = base.follow || selectedSubject
    save()
    ui()
    note(
      kind === 'new'
        ? '人物保留在当前位置，可拖动更换起点'
        : kind === 'angle'
          ? '原表演已就位，移动相机或选择取景角度'
          : '已接上末帧，人物和道具从这里出发',
    )
  }
  function browse(s) {
    if (busy()) return
    loadMaterial(s)
  }
  function drawTiles() {
    const list = filteredShots()
    txt('number', filterId ? list.length + ' / ' + data.shots.length : list.length)
    show('noTakes', !list.length)
    show('basket', data.clips.length)
    txt('basketTime', data.clips.length + ' 段 · ' + fmt(sum()))
    const key = list.map((v) => v.id + v.name + v.image.length + v.b).join('|')
    if (tileKey !== key) {
      tileKey = key
      $('tiles').replaceChildren(
        ...list.map((s) => {
          const tile = document.createElement('div')
          tile.className = 'tile'
          tile.dataset.take = s.id
          const open = document.createElement('button'),
            del = document.createElement('button')
          const img = document.createElement('img')
          img.src = s.image
          img.alt = ''
          const info = document.createElement('span'),
            name = document.createElement('b'),
            subtitle = document.createElement('small')
          name.textContent = s.name
          const n = data.takes[s.take]?.actors.length || 0
          subtitle.textContent =
            (s.photo ? '照片' : fmt(s.b - s.a)) +
            '  ·  ' +
            (s.framing
              ? s.framing.points.length > 1 ||
                (s.framing.points.length && isMovingLens(s.framing.origin))
                ? '已运镜'
                : '已调整'
              : n
                ? n + ' 人'
                : '空镜')
          if (s.framing) subtitle.classList.add('adjusted')
          info.append(name, subtitle)
          open.append(img, info)
          open.title = '回放 ' + s.name
          const uid = s.id,
            get = () => data.shots.find((k) => k.id === uid)
          open.onclick = () => browse(get())
          open.className = 'previewTile'
          del.append(icon('Trash2'))
          del.title = '删除 ' + s.name
          del.onclick = () => removeShot(get())
          del.className = 'removeTile'
          tile.append(open, del)
          return tile
        }),
      )
      $('tiles').scrollTop = 0
    }
    for (const tile of $('tiles').children)
      tile.classList.toggle('selected', inReview() && opened === tile.dataset.take)
  }
  function studioUI() {
    show('hint', true)
    show('undo', true)
    show('clay', true)
    if (watching && !data.shots.some((s) => s.id === opened)) watching = false
    const clipReady = mode === 'edit' && current() && !busy() && !sequence
    if (mode !== 'edit') clipTools = false
    document.body.classList.toggle('mixing', mode === 'edit' && simple && !clipTools && !dub)
    const tidy = clipReady && simple && !clipTools && !proposal
    document.body.classList.toggle('tidy', !!tidy)
    const f = mode === 'film',
      plain = f && simple && !dub,
      rev = inReview(),
      idle = !busy()
    document.body.classList.toggle('simple', plain)
    document.body.classList.toggle('review', rev)
    document.body.classList.toggle('rolling', !!record)
    show('details', (f && idle) || (clipReady && simple))
    if (f) label('details', simple ? 'Route' : 'Video', simple ? '拍摄工具' : '收起工具')
    else label('details', 'Route', tidy ? '调整运镜' : '收起运镜')
    if (mode === 'edit' && simple && !clipTools && !dub && !proposal) {
      for (const k of ['timing', 'keyTools', 'takes', 'navigator', 'reopen']) show(k, false)
    }
    show('shelf', plain)
    show('runner', plain && !record)
    show('titleBlock', plain)
    show('choices', rev)
    show('quickAdd', rev)
    show('single', rev)
    show('lengthLabel', plain && !rev && !record)
    show('screenLength', current() && !busy())
    show('lensMarks', plain && !rev && !record)
    show('numCuts', !!data.clips.length)
    txt('numCuts', data.clips.length)
    if (current() && !busy()) $('clipSeconds').value = +spanOf(current()).toFixed(3)
    if (!plain) {
      $('save').title = ''
      $('record').title = ''
      return
    }

    for (const k of [
      'tools',
      'timing',
      'keyTools',
      'library',
      'methods',
      'camera',
      'combo',
      'resume',
      'takes',
      'export',
      'reopen',
      'scale',
      'scrub',
    ])
      show(k, false)
    if (rev || collapsed) show('navigator', false)
    if (rev) {
      show('record', false)
      show('save', false)
      show('hint', false)
      show('back', true)
    } else {
      show('hint', true)
      txt(
        'hint',
        record
          ? 'WASD 移动 · Q / E 升降 · ' + dragHint(shot) + ' · 空格暂停'
          : proposal
            ? '保存时会记录当前构图，也可以展开拍摄工具调整路径'
            : dragHint(shot) + ' · 滚轮变焦 · WASD 移动 · Q / E 升降',
      )
      if (!record) {
        label('save', 'Check', '存为素材')
        label('record', 'Circle', '手动拍摄')
        $('save').title = '按设定时长保存画面、表演和运镜'
        $('record').title = '立即开始计时，结束拍摄时自动保存'
      }
    }
    show('homeCam', !rev && !record)
    show('quickRig', !rev && !record)
    $('quickRig').value = shot.rig || ''
    txt('kindCaption', rev ? '回放' : record ? '录制' : '取景')
    txt('takeName', rev ? shot.name : dataTag || '片场')
    if (!rev && !record) {
      const targetId = shot.follow || selectedSubject || data.actors[0]?.id || 'gift'
      const name =
        data.actors.find((a) => a.id === targetId)?.name || props[targetId]?.[0] || '全体'
      for (const opt of $('quickRig').options) {
        if (['', 'wide'].includes(opt.value)) continue
        opt.dataset.title ??= opt.textContent
        opt.textContent = opt.dataset.title + ' · ' + name
      }
    }
    txt(
      'badge',
      record
        ? pause
          ? '已暂停'
          : '正在拍摄'
        : rev
          ? running
            ? '正在回放'
            : '素材预览'
          : running
            ? '正在预演'
            : shot.follow
              ? '跟随取景'
              : '自由取景',
    )
    if (!record) $('length').value = +(shot.b - shot.a).toFixed(3)
    $('newTake').disabled = !idle
    for (const k of ['tiles', 'basket']) $(k).inert = !idle
    drawTiles()
  }
  $('seek').oninput = (e) => {
    running = false
    noTrial()
    t = shot.a + +e.target.value
    dirty = true
    ui()
  }
  $('length').onchange = (e) => routeTiming(shot.a, +e.target.value)
  $('clipSeconds').onchange = (e) => {
    const k = current(),
      val = +e.target.value
    if (!k || !Number.isFinite(val) || val < 0.1) return ui()
    stop()
    remember()
    k.rate = (k.b - k.a) / val
    save()
    ui()
  }
  $('normalRate').onclick = () => {
    if (!current()) return
    stop()
    remember()
    delete current().rate
    save()
    ui()
  }
  $('details').onclick = () => {
    if (busy()) return
    if (mode === 'edit') {
      if (proposal) {
        note('先记录构图或回到原画面')
        return
      }
      clipTools = !clipTools
      collapsed = !clipTools
      ui()
      return
    }
    const back = simple
    if (running) running = false
    simple = !back
    watching = false
    collapsed = simple
    if (simple) {
      pen = false
      stroke = null
      choice = ''
      if (opened && matchesSaved()) watching = true
    }
    ui()
  }
  $('newTake').onclick = $('again').onclick = () => startTake('new')
  $('angle').onclick = () => startTake('angle')
  $('continue').onclick = () => startTake('continue')
  $('single').onclick = () => $('export').click()
  $('quickAdd').onclick = () => {
    const s = data.shots.find((v) => v.id === opened)
    if (!s || busy()) return
    stop()
    remember()
    data.clips.push({ shot: copy(s), a: s.a, b: s.b, cover: s.image })
    editing = null
    save()
    ui()
    note(s.name + ' 已加入成片 · 第 ' + data.clips.length + ' 段')
  }
  $('visitEdit').onclick = () => enter('edit')
  $('homeCam').onclick = () => {
    stop()
    remember()
    const s = wideShot()
    s.a = shot.a
    s.b = shot.b
    s.keys[0].t = s.a
    shot = s
    opened = null
    t = s.a
    ui()
  }
  $('quickRig').onchange = (e) => {
    const k = e.target.value
    e.target.blur()
    if (!k) {
      const v = viewPose(),
        old = shot
      stop()
      remember()
      shot = fresh(v)
      shot.a = old.a
      shot.b = old.b
      shot.keys[0].t = shot.a
      ui()
      return
    }
    if (k === 'wide') {
      $('homeCam').click()
      return
    }
    preset(k)
  }

  // The viewport belongs to the operator. Only shot determines the saved frame.
  let session = null,
    countdown = null,
    parked = null,
    mountView = false,
    returnState = null,
    timerOn = false
  let showLive = false,
    pointPreset = '',
    pendingRig = '',
    propsOpen = false,
    resetAfter = false
  const onSet = () => mode !== 'edit' && !dub && !inReview()
  const subjectName = (k) =>
    cast().find((a) => a.id === k)?.name ||
    props[k]?.[0] ||
    (k === 'all' ? '全体' : k?.startsWith('#') ? host.name(k) : k?.startsWith('@') ? '场景点' : '')
  function stashSet() {
    returnState = copy({
      scene: snapshot(),
      duration: data.duration,
      focused,
      shot,
      t,
      top,
      eye,
      actor,
      az,
      tilt,
      zoom,
      mode,
      opened,
      white,
      selectedSubject,
      parked,
      mountView,
    })
  }
  function goHome() {
    if (busy()) return
    if (!returnState) {
      if (inReview() && data.rigs.length) {
        stop()
        watching = false
        shot = data.roam || wideShot()
        delete data.roam
        opened = null
        t = 0
        save()
        ui()
      } else if (inReview()) startTake('continue')
      return
    }
    stop()
    const v = returnState
    returnState = null
    Object.assign(data, v.scene)
    focused = v.focused
    ;({
      shot,
      t,
      top,
      eye,
      actor,
      az,
      tilt,
      zoom,
      mode,
      opened,
      white,
      selectedSubject,
      parked,
      mountView,
    } = v)
    if (performer()) shot = chosen()
    watching = false
    simple = true
    collapsed = true
    recalc()
    world.castFor(cast(), white)
    castTag = ''
    save()
    ui()
  }
  function commitView() {
    if (fly) flyStep(3)
    if (proposal) {
      put(shot, proposal, t)
      proposal = null
    }
  }
  function addPerformer() {
    if (busy() || inReview()) return

    if (!performer()) enterFloor()
    $('person').click()
  }
  function pickPilot(i) {
    if (!busy() && i >= cast().length) personAt(i).enabled = true
    if (choice) return applyPick(personAt(i).id)
    if (busy()) return

    if (!performer()) enterFloor()
    if (i === cast().length) return $('selectGift').click()
    selectActor(i)
  }
  function withLive(fn) {
    showLive = true
    try {
      return fn()
    } finally {
      showLive = false
    }
  }
  let hoveredObject = null,
    pendingOutline = null,
    outlineTries = 0,
    pendingHover = null
  function findHit(e) {
    const r = ray(e)
    const person = world.actorHit(r)
    let hit = person && { ...person, key: cast()[person.index].id }
    for (const [object, key] of [
      [plant, 'pot'],
      [box, 'gift'],
    ]) {
      if (!object.visible) continue
      const surface = r.intersectObject(object, true)[0]
      if (surface && (!hit || surface.distance < hit.distance))
        hit = { object, key, distance: surface.distance }
    }
    if (hit) r.far = hit.distance
    return host.pick(r) ?? hit
  }
  function clearTargetHover() {
    pendingHover = pendingOutline = null
    if (hoveredObject) world.clearHover()
    hoveredObject = null
    show('targetCursor', false)
  }
  function highlightAt(e, actorIndex = null) {
    pendingHover = { clientX: e.clientX, clientY: e.clientY, actorIndex }
  }
  function updateTargetHover() {
    const e = pendingHover
    pendingHover = null
    if (!choice && !tuning?.picking) return clearTargetHover()
    const hit =
      e.actorIndex == null
        ? findHit(e)
        : {
            object: world.actorObject(e.actorIndex),
            key: cast()[e.actorIndex]?.id,
          }
    if (!hit?.object || !hit.key) return clearTargetHover()
    if (hoveredObject?.object !== hit.object) {
      hoveredObject = pendingOutline = hit
      outlineTries = 0
      txt('targetCursor', subjectName(hit.key))
      show('targetCursor', true)
    }
    const parent = document.body.classList.contains('onFloor') ? $('finder') : $('stage')
    if ($('targetCursor').parentElement !== parent) parent.append($('targetCursor'))
    const el = $('targetCursor'),
      b = el.parentElement.getBoundingClientRect(),
      x = clamp(e.clientX - b.left, 0, b.width)
    el.style.maxWidth = 'min(220px, 40%)'
    el.style.overflow = 'hidden'
    el.style.whiteSpace = 'nowrap'
    el.style.textOverflow = 'ellipsis'
    el.style.transform =
      x > b.width / 2 ? 'translate(calc(-100% - 20px), -50%)' : 'translate(20px, -50%)'
    el.style.left = x + 'px'
    el.style.top = clamp(e.clientY - b.top, 21, b.height - 21) + 'px'
  }
  function chooseTarget(e) {
    const hit = findHit(e)
    if (!hit) return note('请点选画面中的人物或物品')
    applyPick(hit.key)
  }
  function beginPick(which, rig = '') {
    if (busy() || inReview()) return
    const cancel = choice === which
    if (!performer()) commitView()
    else settle()
    stop()
    pendingRig = rig
    if (!cancel) {
      choice = which
      scout = performer()
        ? { ...flat(actView()), ...(eye === 'top' ? top : {}) }
        : { ...viewPose() }
    }
    ui()
  }
  function applyPick(k) {
    if (!choice) return
    const which = choice
    if (which === 'rig') {
      if (['first', 'shoulder'].includes(pendingRig) && !cast().some((a) => a.id === k))
        return note('这个构图需要选择人物')
      pointPreset = k
      preset(pendingRig)
      pointPreset = ''
      save()
    } else {
      setTarget(which, k)
      save()
      note((which === 'look' ? '看向' : '跟随') + ' · ' + subjectName(k))
    }
  }
  function setAngle(kind) {
    show('angleList', false)
    if (kind === 'free' || kind === 'wide') {
      const old = chosen(),
        v = resolve(old, t)
      stop()
      remember()
      const lens = kind === 'free' ? fresh(v) : wideShot()
      lens.a = old.a
      lens.b = old.b
      lens.keys[0].t = lens.a
      if (selectedRig()) {
        selectedRig().cam = lens
        if (performer()) shot = lens
      } else {
        shot = lens
        opened = null
      }
      save()
      ui()
      return
    }
    const k = performer()
      ? who()?.id || chosen().follow || chosen().look
      : chosen().follow || chosen().look
    if (k && (!['first', 'shoulder'].includes(kind) || cast().some((a) => a.id === k))) {
      pointPreset = k
      preset(kind)
      pointPreset = ''
      save()
      return
    }
    beginPick('rig', kind)
  }
  // One clock advances the whole scene. A performer takes over only on the first movement.
  function takeControl() {
    if (!session || !performer() || !who() || actRec || pause) return
    live = { ...sampleTrack(who(), t) }
    actRec = { start: t, frames: [{ ...live, t }], waves: who().waves.filter((w) => w < t) }
    ui()
  }
  function stageLimit() {
    return Math.max(
      shot.b,
      ...data.rigs.map((r) => r.cam.b),
      data.minimum || 0,
      ...data.actors.map((a) => a.duration),
      data.prop.duration,
      data.plant.duration,
    )
  }
  function beginRun(practice) {
    if (busy() || !onSet()) return
    const held = [...keys],
      walkGoal = goal,
      moves = queue,
      air = fly
    const moving = held.some((k) => 'wasdqe'.includes(k) && k.length === 1)
    const current = performer() && live ? { ...live } : null
    if (performer()) settle()
    else if (!air) commitView()
    const at = resetAfter || t >= stageLimit() - 0.035 ? shot.a : t
    resetAfter = false
    stop()
    t = at
    session = {
      at,
      practice,
      original: copy(shot),
      before: copy(data.rigs),
      logs: new Map(),
      hand: includeHand(),
    }
    for (const k of held) keys.add(k)
    if (performer() && actor >= 0 && (moving || walkGoal)) {
      takeControl()
      if (current) {
        live = current
        actRec.frames = [{ ...live, t }]
      }
      goal = walkGoal
      queue = moves
    }
    if (air) fly = air
    if (!performer()) {
      record = { start: t, base: baseAt(shot, t), samples: [], guided: shot.keys.length > 1 }
      log()
    }
    ui()
  }
  function mergeActor() {
    if (!actRec || !live) return
    const v = who(),
      r = actRec,
      first = r.start
    const frames = v.frames
      .filter((k) => k.t < first - 0.001)
      .concat(
        r.frames.filter((k) => k.t < t - 0.002),
        [{ ...live, t }],
      )
    const keylist = frames.map((p) => pathKey(p, p.t))
    const path = simplify(keylist)
    v.keys = path
    v.frames = frames
    v.waves = [...r.waves]
    v.duration = t
    v.manual = true
  }
  function filmTrack(shot, rig) {
    const s = copy(shot)
    delete s.photo
    delete s.image
    delete s.id
    delete s.take
    const a = session.at,
      b = t
    if (rig && session.logs.has(rig.id)) {
      const raw = session.logs.get(rig.id)
      s.keys = simplify(raw)
      s.raw = raw
      s.explicit = true
      s.soft = false
    } else if (!rig && record) {
      log()
      const raw = record.samples.map((k) => pathKey(k, k.t))
      s.keys = simplify(raw)
      s.raw = raw
      s.explicit = true
      s.soft = true
    } else {
      const keys = [
        pathKey(baseAt(shot, a), a),
        ...shot.keys.filter((v) => v.t > a + 0.001 && v.t < b - 0.001).map((v) => copy(v)),
        pathKey(baseAt(shot, b), b),
      ]
      if (shot.soft)
        for (let i = 0; i < keys.length - 1; i++)
          keys[i].shape = splitShape(shot, keys[i].t, keys[i + 1].t)
      s.keys = keys
    }
    if (shot.orbit)
      s.turns = [a, ...(shot.turns || []).map((k) => k.t).filter((v) => v > a && v < b), b].map(
        (at) => ({ t: at, angle: orbit(shot, at) }),
      )
    Object.assign(s, { a, b, fit: false })
    return s
  }
  function putInShelf(s, snap = snapshot()) {
    const uid = id(),
      v = copy(s)
    v.wash = white
    v.take = archive(snap)
    v.id = uid
    v.name = v.batch
      ? (v.photo ? '照片 ' : '第 ') +
        String(v.batch).padStart(2, '0') +
        (v.photo ? ' · ' : ' 条 · ') +
        v.angle
      : (v.photo ? '照片 ' : '素材 ') + String(++data.serial).padStart(2, '0')
    v.image = capture(v, v.a)
    data.shots.unshift(v)
    tileKey = ''
    editing = null
    return v
  }
  function closeRun(action) {
    if (!session) return
    if (action !== 'drop' && t - session.at < 0.1) return note('请先录制一小段')
    const q = session,
      end = t
    sampleRigs(true)
    const group =
      action === 'save'
        ? lenses(q.hand).map(({ lens, rig, angle }) => ({ s: filmTrack(lens, rig), angle, rig }))
        : []
    const liveView = record ? copy(record.base) : null
    if (action !== 'drop') {
      remember()
      const h = history.at(-1)
      h.data.rigs = copy(q.before)
      h.t = q.at
      h.shot = performer()
        ? h.data.rigs.find((r) => r.id === focused)?.cam || q.original
        : q.original
      mergeActor()
    }
    const held = [...keys]
    live = record = actRec = session = null
    stop()
    if (action === 'save' && !performer()) for (const k of held) keys.add(k)
    if (action === 'drop') {
      data.rigs = q.before
      shot = performer() ? selectedRig()?.cam || q.original : q.original
      t = q.at
      resetAfter = false
    } else {
      const v = saveGroup(group, snapshot())
      if (liveView) {
        const still = copy(q.original)
        if (q.original.keys.length === 1 && !q.original.orbit)
          still.keys = [pathKey(liveView, still.a)]
        shot = still
      }
      t = action === 'keep' ? q.at : end
      if (action === 'keep') {
        data.rigs = q.before
        shot = performer() ? selectedRig()?.cam || q.original : q.original
      }
      resetAfter = action === 'save'
      for (const r of data.rigs) syncLength(r.cam)
      data.duration = Math.max(data.duration, end)
      opened = null
      save()
      ui()
      return note(
        v
          ? group.length > 1
            ? '已同步保存 ' + group.length + ' 段素材'
            : v.name + ' 已保存 · 点缩略图回看或重拍'
          : '已保留人物表演，回到起点',
      )
    }
    save()
    ui()
    note('已回到本次起点')
  }
  function togglePause() {
    pause = !pause
    keys.clear()
    ui()
  }
  function playSet() {
    if (countdown) return clearCountdown()
    if (session) return togglePause()
    if (placing || choice) return
    beginRun(true)
  }
  function clearCountdown() {
    if (countdown) clearInterval(countdown)
    countdown = null
    show('counter', false)
    keys.clear()
    ui()
  }
  function withTimer(fn) {
    if (countdown) return clearCountdown()
    if (!timerOn || session || inReview()) return fn()
    let n = 3
    keys.clear()
    txt('counter', n)
    show('counter', true)
    countdown = setInterval(() => {
      if (--n === 0) {
        clearCountdown()
        fn()
      } else txt('counter', n)
    }, 1000)
    ui()
  }
  function shutter() {
    if (countdown) return clearCountdown()
    if (session) return closeRun('save')
    if (!onSet() || placing || choice) return
    withTimer(() => beginRun(false))
  }
  function photo() {
    if (mode === 'edit' || dub || job || placing || choice) return
    withTimer(() => {
      const frozen = withLive(() => ({
        actors: cast().map((a) => park(a, t)),
        prop: park(data.prop, t),
        plant: park(data.plant, t),
        holder: data.holder,
        minimum: 0,
      }))
      const group = lenses(includeHand()).map(({ lens, rig, angle }) => {
        const pose = withLive(() =>
          resolve(lens, t, rig ? undefined : record?.base || proposal || undefined),
        )
        const s = fresh(pose, lens.hide)
        s.photo = true
        s.b = 3
        if (lens.look) {
          s.focusPoint = withLive(() => target(lens.look, t))?.toArray()
          s.focusId = lens.look
        }
        return { s, angle, rig }
      })
      if (!session) remember()
      const v = saveGroup(group, frozen)
      save()
      ui()
      $('flash').animate([{ opacity: 0.75 }, { opacity: 0 }], { duration: 265 })
      note(
        group.length > 1
          ? '已保存 ' + group.length + ' 张照片'
          : v.name + ' 已保存 · 在素材库下载 PNG',
      )
    })
  }
  function exportPhoto() {
    stop()
    const r = world.renderer
    try {
      r.setSize(1920, 1080, false)
      actors(0, shot.hide, false)
      renderCam(shot, resolve(shot, 0), 0)
      const link = document.createElement('a')
      link.download = shot.name + '.png'
      link.href = C.toDataURL('image/png')
      link.click()
    } finally {
      resize()
      ui()
    }
  }
  function renderFocus(s, at) {
    return s.photo && s.focusPoint ? vec(...s.focusPoint) : target(s.look, at)
  }
  const normalDetails = $('details').onclick,
    normalBack = $('back').onclick,
    normalSave = $('save').onclick,
    normalRecord = $('record').onclick
  $('tripod').onclick = mount

  $('addCast').onclick = addPerformer
  $('returnTop').onclick = () => selectActor(-1)
  $('propsToggle').onclick = () => {
    propsOpen = !propsOpen
    ui()
  }
  $('giftPilot').onclick = () => pickPilot(cast().length)
  $('plantPilot').onclick = () => pickPilot(cast().length + 1)
  $('timer').onclick = () => {
    timerOn = !timerOn
    ui()
    note(timerOn ? '下次拍摄或拍照将倒计时 3 秒' : '已关闭倒计时')
  }
  $('snap').onclick = photo
  $('discardRun').onclick = () => closeRun('drop')
  $('keepAct').onclick = () => closeRun('keep')
  $('quickPen').onclick = () => penMode()
  $('waveNow').onclick = () => {
    takeControl()
    $('wave').click()
  }
  $('back').onclick = () => {
    if (!onSet()) return normalBack()
    if (session) return closeRun('drop')
    stop()
    t = shot.a
    resetAfter = false
    ui()
  }
  $('record').onclick = () => (onSet() ? shutter() : normalRecord())
  $('save').onclick = () => {
    if (!onSet()) return normalSave()
    if (performer()) {
      takeCamera()
      return
    }
    commitView()
    stop()
    remember()
    const v = putInShelf(shot)
    save()
    ui()
    note(v.name + ' 已保存')
  }
  $('single').onclick = () => (shot.photo ? exportPhoto() : $('export').click())
  $('leaveReview').onclick = goHome
  $('details').onclick = () => {
    if (!onSet()) return normalDetails()
    if (busy()) return
    simple = !simple
    collapsed = simple
    pen = false
    stroke = null
    choice = ''
    ui()
  }
  $('film').onclick = () => {
    if (busy()) return
    if (inReview()) return goHome()
    if (mode === 'edit') {
      simple = true
      enter('film')
      return
    }
    simple = true
    ui()
  }
  $('seek').oninput = (e) => {
    if (session || countdown || tuning?.pending) return
    resetAfter = false
    running = false
    noTrial()
    t = (inReview() ? shot.a : 0) + +e.target.value
    dirty = true
    ui()
  }
  $('seek').onchange = (e) => e.target.blur()
  for (const k of ['Follow', 'Look']) {
    $('point' + k).onclick = () => beginPick(k.toLowerCase())
    $('un' + k).onclick = () => {
      setTarget(k.toLowerCase(), '')
      save()
    }
  }
  C.addEventListener('pointerleave', clearTargetHover)
  $('angleBtn').onclick = () => show('angleList', $('angleList').hidden)
  document.addEventListener('pointerdown', (e) => {
    if (!$('angles').contains(e.target)) show('angleList', false)
  })
  for (const [k, name] of Object.entries({
    wide: '场地全景',
    free: '解除绑定',
    back: '背后',
    side: '侧面',
    front: '正面',
    sky: '俯拍',
    shoulder: '过肩',
    first: '第一人称',
    orbit: '环绕',
  })) {
    const b = document.createElement('button')
    b.dataset.rig = k
    b.textContent = name
    b.onclick = () => setAngle(k)
    $('angleList').append(b)
  }
  function hasTiming() {
    return (
      shot.keys.length > 1 ||
      shot.orbit ||
      shot.explicit ||
      shot.a > 0 ||
      data.minimum ||
      data.actors.some((a) => a.duration) ||
      data.prop.duration ||
      data.plant.duration
    )
  }
  function setClock() {
    if (mode === 'edit' || dub || !shot) return
    const a = inReview() ? shot.a : 0,
      b = inReview() ? shot.b : Math.max(stageLimit(), t)
    const seek = $('seek')
    if (simple && !session) {
      seek.max = b - a
      seek.value = t - a
      seek.style.setProperty('--progress', 100 * clamp((t - a) / (b - a || 1), 0, 1) + '%')
      txt('clock', !inReview() && !hasTiming() ? fmt(t) : fmt(t - a) + ' / ' + fmt(b - a))
    }
    if (session) txt('clock', fmt(t - session.at) + (pause ? ' · 暂停' : ''))
    rackClock()
  }
  function setUI() {
    const scene = onSet(),
      a = performer(),
      rev = inReview(),
      base = scene && simple,
      player = a && actor >= 0
    const frozen = !!session || !!countdown,
      idle = !frozen,
      pickMode = !!choice || placing
    const cls = document.body.classList
    cls.toggle('unified', scene)
    cls.toggle('onFloor', base)
    cls.toggle('seated', a && scene)
    cls.toggle('pointing', !!choice)
    cls.toggle('taking', !!session)
    cls.toggle('rehearsal', !!session?.practice)
    if (base) {
      cls.add('simple')
      cls.toggle('rolling', !!session)
    }
    if (!choice) show('targetCursor', false)
    show('setBar', scene)
    show('liveSide', base)
    show('monitorWrap', scene && a)
    show('controlBand', base && player && !placing)
    show('leaveReview', rev)
    show('reviewName', rev)
    show('pickLabel', !!choice)
    show('timerBox', (scene && !pickMode) || (rev && !shot.photo))
    show('discardRun', !!session)
    show('keepAct', !!session?.practice && player)
    show('waveNow', !!session && player && !isProp() && !pause)
    show('quickPen', !frozen)
    show('returnTop', !frozen)

    $('film').classList.toggle('on', mode !== 'edit')
    if (rev) {
      txt('reviewName', shot.name)
      show('details', false)
      show('titleBlock', false)
      label('single', 'Download', shot.photo ? '下载 PNG' : '单独导出')
      show('timer', false)
      show('runner', !shot.photo)
      show('play', !shot.photo)
      show('clock', !shot.photo)
      show('back', !shot.photo)
      if (shot.photo) txt('badge', '照片预览')
    }
    if (!scene) {
      if (!rev) {
        show('clock', true)
        if ($('eyes').parentElement !== $('setTools')) $('setTools').append($('eyes'))
      }
      return
    }
    show('clock', true)
    show('timer', idle)
    show('snap', !countdown)
    $('timer').classList.toggle('on', timerOn)
    label('timer', 'Timer', timerOn ? '3 秒' : '')
    $('timer').setAttribute('aria-pressed', timerOn)
    show('backToSet', mountView)
    show('tripod', !mountView)
    show('titleBlock', false)
    label('tripod', a ? 'PinOff' : 'Pin', a ? '自由漫游' : '架设 ' + nextTag())
    $('tripod').classList.toggle('fixed', a)
    for (const b of $('setBar').querySelectorAll('button')) b.disabled = frozen
    for (const k of ['Follow', 'Look']) {
      const type = k.toLowerCase(),
        v = chosen()[type],
        btn = $('point' + k)
      label(
        'point' + k,
        k === 'Follow' ? 'Crosshair' : 'ScanEye',
        (k === 'Follow' ? '跟随' : '看向') + (v ? ' · ' + subjectName(v) : ''),
      )
      btn.classList.toggle('active', !!v || choice === type)
      show('un' + k, !!v)
    }
    if (choice)
      txt(
        'pickLabel',
        choice === 'rig'
          ? '点选构图主体'
          : choice === 'look'
            ? '点选要看向的人、物或位置'
            : '点选要跟随的人或物',
      )
    show('details', idle && !pickMode)
    label('details', 'Route', simple ? '更多工具' : '收起工具')
    if (!base) {
      if ($('eyes').parentElement !== $('setTools')) $('setTools').append($('eyes'))
      if (a) {
        $('liveSide').hidden = false
        show('stageCast', false)
      }
      show('play', !pickMode)
      show('record', !pickMode)
      if (a) show('save', false)
      if (!session) label('save', a ? 'Video' : 'Check', a ? '拿起相机' : '直接保存整段')
    } else {
      show('stageCast', true)
      if ($('eyes').parentElement !== $('eyeSlot')) $('eyeSlot').append($('eyes'))
      for (const k of [
        'tools',
        'timing',
        'keyTools',
        'library',
        'methods',
        'camera',
        'combo',
        'resume',
        'takes',
        'export',
        'scale',
        'scrub',
        'setTools',
        'actors',
        'save',
        'lengthLabel',
        'guide',
        'cancel',
        'newTake',
      ])
        show(k, false)
      show('shelf', true)
      show('runner', !frozen && hasTiming())
      show('back', idle && !pickMode)
      show('reopen', false)
      show('navigator', !collapsed && pen && !choice)
      show('play', !pickMode && !countdown)
      show('record', !pickMode)
      show('hint', true)
      show('eyes', player && !isProp())
      show('lensMarks', !a && !frozen)
      drawTiles()
      show(
        'newTake',
        idle &&
          !pickMode &&
          (data.actors.some((p) => p.duration > 0) ||
            data.prop.duration > 0 ||
            data.plant.duration > 0),
      )

      $('players').replaceChildren(
        ...cast().map((p, i) => {
          const b = document.createElement('button')
          b.dataset.player = i
          b.innerHTML = '<em></em><span></span>'
          b.firstChild.style.setProperty('--tone', color(i))
          b.firstChild.textContent = p.name
          b.lastChild.textContent = p.duration ? fmt(p.duration) : '待命'
          b.classList.toggle('active', i === actor && a)
          b.disabled = frozen
          b.onclick = () => pickPilot(i)
          return b
        }),
      )
      show('propLine', propsOpen && !frozen)
      $('propsToggle').disabled = frozen
      txt('pilotName', player ? '控制 ' + who().name : '')
      $('quickPen').classList.toggle('on', pen)
      label('quickPen', 'Route', pen ? '完成绘制' : '画路径')
      txt(
        'castHint',
        !cast().length
          ? '点「加人物」，再点地面放下。'
          : player
            ? who()?.duration
              ? '拖动会平移整条路径。点「重新走位」仅保留当前位置。'
              : '拖动人物换站位，点地面或 WASD 行走。'
            : '点击人物即可控制，相机会留在原地。',
      )
      show('castHint', !frozen)
      for (const k of ['tiles', 'basket']) $(k).inert = frozen
      txt(
        'hint',
        pickMode
          ? placing
            ? '点击空地放下人物 · Esc 取消'
            : '拖动观察 · 滚轮变焦 · 单击选择 · Esc 取消'
          : frozen
            ? session?.practice
              ? '满意就用这次，或回到起点再来。'
              : '空格暂停或继续 · R 结束 · P 抓拍'
            : pen
              ? '按住拖动画线，完成后预演'
              : player
                ? 'WASD 行走 · 拖动观察 · 右侧为相机画面'
                : a
                  ? '点选人物进行控制 · 拖动监视器调机位'
                  : dragHint(shot) + ' · 滚轮变焦 · WASD 移动 · Q / E 升降 · R 拍摄',
      )
    }
    if (session || countdown) {
      for (const k of [
        'save',
        'cancel',
        'undo',
        'clay',
        'pen',
        'timing',
        'tools',
        'library',
        'keyTools',
        'takes',
        'export',
        'back',
      ])
        show(k, false)
    } else {
      show('undo', true)
      show('clay', true)
    }
    if (session) {
      label('play', pause ? 'Play' : 'Pause', pause ? '继续' : '暂停')
      label(
        'record',
        session.practice ? 'Check' : 'Square',
        session.practice ? '就用这次' : '结束拍摄',
      )
    } else {
      label('play', 'Play', '预演')
      label('record', 'Circle', countdown ? '取消倒计时' : '拍摄')
      $('record').title = 'R 开始或结束拍摄'
    }
    txt(
      'badge',
      placing
        ? '点击地面放置人物'
        : session
          ? pause
            ? '已暂停'
            : session.practice
              ? '预演中'
              : '正在拍摄'
          : mountView
            ? '调整机位'
            : a
              ? '相机已架好 · 操作视角'
              : dataTag || '手持相机',
    )
    $('badge').classList.toggle('live', !!session && !session.practice)
  }
  // A rig owns its lens. The scout view can move on independently.
  let focused = null,
    large = null
  const markers = []
  const selectedRig = () =>
    onSet() && (data.rigs.find((r) => r.id === focused) || (performer() ? data.rigs.at(-1) : null))
  const chosen = () => selectedRig()?.cam || shot
  function nextTag() {
    let i = 0,
      tag
    do {
      tag = String.fromCharCode(65 + (i % 26)) + (i < 26 ? '' : String(Math.floor(i / 26) + 1))
      i++
    } while (
      data.rigs.some((r) => r.tag === tag) ||
      data.standby?.some((r) => r.tag === tag) ||
      data.shots.some((s) => s.angle === '机位 ' + tag)
    )
    return tag
  }
  function mount() {
    if (busy() || !onSet()) return
    if (performer()) return takeCamera()
    commitView()
    stop()
    remember()
    const rig = { tag: nextTag(), id: id(), cam: copy(shot) }
    data.rigs.push(rig)
    shot = fresh(resolve(shot, t), shot.hide)
    opened = null
    focused = null
    dataTag = ''
    recalc()
    save()
    ui()
    note('已架设 ' + rig.tag + ' · 继续漫游，或点人物表演')
  }
  function enterFloor() {
    if (!data.rigs.length) mount()
    commitView()
    stop()
    data.roam = shot
    opened = null
    mode = 'act'
    actor = -1
    collapsed = true
    eye = 'top'
    top = { ...viewPose() }
    shot = chosen()
    focused = selectedRig().id
    recalc()
    save()
    ui()
  }
  function takeCamera() {
    if (busy()) return
    settle()
    stop()
    mode = 'film'
    actor = -1
    watching = false
    focused = null
    shot = data.roam || fresh(resolve(shot, t))
    delete data.roam
    collapsed = simple
    recalc()
    save()
    ui()
  }
  function focusRig(r) {
    if (!onSet() || choice || placing) return
    focused = r
    if (performer()) shot = chosen()
    dirty = true
    ui()
  }
  $('lensOwner').onclick = () => {
    if (!performer()) focusRig(null)
  }
  $('restoreRack').onclick = () => {
    if (busy()) return
    remember()
    for (const r of data.standby) {
      if (data.rigs.some((a) => a.tag === r.tag)) r.tag = nextTag()
      data.rigs.push(r)
    }
    delete data.standby
    save()
    ui()
  }
  function removeRig(uid) {
    if (busy()) return
    const r = data.rigs.find((a) => a.id === uid)
    if (!r) return
    remember()
    data.rigs.splice(data.rigs.indexOf(r), 1)
    if (focused === uid) focused = null
    if (performer()) {
      if (!data.rigs.length) takeCamera()
      else shot = chosen()
    }
    save()
    ui()
    note('机位 ' + r.tag + ' 已撤下 · 可撤销')
  }
  $('handCheck').onchange = () => {
    data.withHand = $('handCheck').checked
    save()
    ui()
  }
  const includeHand = () => !onSet() || !data.rigs.length || (!performer() && !!data.withHand)
  function lenses(hand) {
    const group = onSet()
      ? data.rigs.map((rig) => ({ rig, lens: rig.cam, angle: '机位 ' + rig.tag }))
      : []
    if (hand) group.push({ lens: source(), angle: group.length ? '手持' : '' })
    return group
  }
  function saveGroup(group, snap) {
    if (!group.length) return
    const batch = group[0].angle ? ++data.serial : 0
    let v
    for (const { s, angle, rig } of group.slice().reverse()) {
      if (rig) s.rigId = rig.id
      if (batch) Object.assign(s, { angle, batch })
      v = putInShelf(s, snap)
    }
    return v
  }
  // Keep static and scripted rigs compact. Log a path only after a live adjustment.
  function beginTrim(r) {
    if (!session) {
      remember()
      return
    }
    if (session.logs.has(r.id)) return
    const keys = []
    if (r.cam.keys.length === 1) keys.push(pathKey(baseAt(r.cam, session.at), session.at))
    else
      for (let at = session.at; at < t; at += 1 / TAKE_FPS)
        keys.push(pathKey(baseAt(r.cam, at), at))
    session.logs.set(r.id, keys)
    sampleRigs(true)
  }
  function sampleRigs(force = false) {
    if (!session.logs.size) return
    for (const r of data.rigs) {
      const seq = session.logs.get(r.id)
      if (!seq) continue
      const d = t - (seq.at(-1)?.t ?? -1)
      if (!force && d < 0.025) continue
      if (d < 0.0001) seq.pop()
      seq.push(pathKey(baseAt(r.cam, t), t))
    }
  }
  function shiftRig(r, d) {
    for (const k of [...r.cam.keys, ...(r.cam.raw || [])]) shiftKeyPosition(k, d)
    cards.get(r.id).frameTime = null
    dirty = true
  }
  function adjust(r, dx, dy, up, factor = 1) {
    const s = r.cam
    if ((dx || dy) && (up || boundCamera(s))) {
      const v = withLive(() => dragShift(s, resolve(s, t), dx, dy, up))
      return shiftRig(r, v)
    }
    cards.get(r.id).frameTime = null
    for (const k of [...s.keys, ...(s.raw || [])]) {
      if (dx || dy) turnView(k, dx, dy)
      k.f = clamp(k.f * factor, 8, 150)
    }
    dirty = true
  }
  function restoreSize() {
    if (!large) return
    const { card, slot } = large
    large = null
    card.classList.remove('enlarged')
    slot.replaceWith(card)
    updateExpand(card, false)
    dirty = true
  }
  function updateExpand(card, on) {
    const btn = card.querySelector('.expand')
    btn.title = on ? '取消全屏' : '全屏'
    btn.setAttribute('aria-label', btn.title)
    btn.replaceChildren(icon(on ? 'Minimize2' : 'Maximize2'))
  }
  function expand(card) {
    if (large) {
      if (document.fullscreenElement === card) document.exitFullscreen().catch(restoreSize)
      else restoreSize()
      return
    }
    const slot = document.createElement('div')
    slot.style.aspectRatio = '16/9'
    card.replaceWith(slot)
    document.body.append(card)
    large = { card, slot }
    card.classList.add('enlarged')
    updateExpand(card, true)
    dirty = true
    if (card.requestFullscreen) card.requestFullscreen().catch(() => {})
  }
  document.addEventListener('fullscreenchange', () => {
    if (!document.fullscreenElement) restoreSize()
    dirty = true
  })
  window.addEventListener(
    'keydown',
    (e) => {
      if (activeAnchor || !large || e.key !== 'Escape') return
      e.stopImmediatePropagation()
      expand(large.card)
    },
    true,
  )
  function makeCard(uid) {
    const card = document.createElement('div')
    card.className = 'rigCard'
    card.dataset.rigId = uid
    card.innerHTML =
      '<canvas width="384" height="216"></canvas><b></b><button class="removeRig"></button><button class="expand"></button><span class="fullClock"></span>'
    const c = card.firstChild,
      get = () => data.rigs.find((r) => r.id === uid)

    installFrameAnchor(c, uid)
    const del = card.querySelector('.removeRig')
    del.title = '撤下机位 ' + get().tag
    del.setAttribute('aria-label', del.title)
    del.append(icon('Trash2'))
    del.onclick = () => removeRig(uid)
    card.querySelector('.expand').onclick = () => {
      focusRig(uid)
      expand(card)
    }
    updateExpand(card, false)
    let drag, zoomEnd
    c.oncontextmenu = (e) => e.preventDefault()
    c.onpointerdown = (e) => {
      if (!e.isPrimary || choice || placing || countdown) return
      e.preventDefault()
      focusRig(uid)
      c.setPointerCapture(e.pointerId)
      drag = { x: e.clientX, y: e.clientY, up: e.button === 2 || e.shiftKey }
    }
    c.onpointermove = (e) => {
      if (!drag || !c.hasPointerCapture(e.pointerId) || !get()) return
      const dx = e.clientX - drag.x,
        dy = e.clientY - drag.y
      if (!drag.moved || drag.run !== session) {
        if (Math.hypot(dx, dy) < 2) return
        beginTrim(get())
        drag.moved = true
        drag.run = session
      }
      adjust(get(), dx / c.clientWidth, dy / c.clientHeight, drag.up)
      drag.x = e.clientX
      drag.y = e.clientY
    }
    c.onlostpointercapture = () => {
      if (drag?.moved) {
        save()
        dirty = true
      }
      drag = null
    }
    c.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault()
        if (choice || placing || countdown) return
        if (focused !== uid) focusRig(uid)
        if (!zoomEnd || session) beginTrim(get())
        adjust(get(), 0, 0, false, zoomFactor(e))
        clearTimeout(zoomEnd)
        zoomEnd = setTimeout(() => {
          zoomEnd = null
          save()
        }, 160)
      },
      { passive: false },
    )
    return card
  }
  const cards = new Map()
  const visibleCards = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      entry.target.offscreen = !entry.isIntersecting
      if (entry.isIntersecting) {
        entry.target.frameTime = null
        dirty = true
      }
    }
  })
  function syncRack() {
    const scene = onSet(),
      list = scene ? data.rigs : [],
      n = list.length
    if (large && !list.some((r) => r.id === large.card.dataset.rigId)) restoreSize()
    document.body.classList.toggle('hasRigs', !!n)
    show('liveSide', scene && (simple || n))
    show('monitorWrap', !!n)
    if (!scene) return
    if (performer() && n) shot = chosen()
    const active = selectedRig()
    show('restoreRack', !!data.standby)
    show('lensOwner', !!n)
    txt('lensOwner', active ? '机位 ' + active.tag : '手持')
    $('lensOwner').disabled = busy() || performer() || !active
    $('lensOwner').title = performer() ? '点另一个监视器切换控制' : '点击切回手持构图'
    if (!n) {
      for (const c of cards.values()) {
        visibleCards.unobserve(c)
        c.remove()
      }
      cards.clear()
      return
    }
    show('stageCast', simple)
    const grid = $('monitorGrid')
    for (const [uid, c] of cards)
      if (!list.some((r) => r.id === uid)) {
        visibleCards.unobserve(c)
        c.remove()
        cards.delete(uid)
      }
    for (const r of list) {
      if (!cards.has(r.id)) {
        const c = makeCard(r.id)
        cards.set(r.id, c)
        grid.append(c)
        visibleCards.observe(c)
      }
      const c = cards.get(r.id)
      c.frameTime = null
      c.firstChild.title = dragHint(r.cam) + ' · 滚轮变焦 · 右键或 Shift 拖动平移和升降'
      c.classList.toggle('chosen', active === r)
      c.querySelector('b').textContent = r.tag
      c.querySelector('.removeRig').hidden = busy() || placing || !!choice
    }
    grid.classList.toggle('single', n === 1)
    show('includeHand', !performer())
    $('handCheck').checked = !!data.withHand
    $('handCheck').disabled = busy()
    txt('rackTitle', n + ' 台机位')
    if (!busy() && !placing && !choice && !pen && simple && !performer() && active)
      txt(
        'hint',
        '机位 ' + active.tag + ' · ' + dragHint(active.cam) + ' · WASD 移动 · 点击主画面回到手持',
      )
    if (!busy()) label('record', 'Circle', '拍摄 · ' + (n + Number(includeHand())) + ' 路')
  }
  function rackClock() {
    if (!data.rigs.length) return
    const status = session
      ? (pause ? '暂停 ' : session.practice ? '预演 ' : '录制 ') + fmt(t - session.at)
      : '同步监看'
    txt('liveTime', status)
    if (large) large.card.querySelector('.fullClock').textContent = status
  }
  function renderMonitor() {
    const renderer = world.renderer

    try {
      for (const r of data.rigs) {
        const card = cards.get(r.id)
        if (!card || (large ? large.card !== card : card.offscreen)) continue
        const c = card.firstChild,
          s = r.cam
        const w = Math.floor(Math.min(C.width, large ? C.width : 384) / 16) * 16,
          h = (w * 9) / 16
        if (!w) continue
        if (!live && !pick && !card.wasMoving && card.frameTime === t && c.width === w) continue
        card.wasMoving = !!(live || pick)
        card.frameTime = t
        if (c.width !== w) {
          c.width = w
          c.height = h
        }
        renderer.setViewport(0, 0, w, h, c)
        withLive(() => {
          actors(t, s.hide, performer())
          const v = resolve(s, t)
          renderCam(s, v, t)
          syncFrameAnchor(c, s, v, !choice && !placing && !countdown)
        })
      }
    } finally {
      renderer.setViewport(0, 0, C.width, C.height)
    }
  }
  function drawTripod(c) {
    markers.length = 0
    const w = C.clientWidth,
      h = C.clientHeight
    for (const r of data.rigs) {
      const v = withLive(() => resolve(r.cam, t)),
        base = vec(v.x, v.y, v.z).project(world.cam)
      if (base.z > 1) continue
      const x = clamp(((1 + base.x) * w) / 2, 20, w - 20)
      let y = clamp(((1 - base.y) * h) / 2, 28, h - 20)
      while (y > 36 && markers.some((m) => Math.hypot(m.x - x, m.y - y) < 27)) y -= 28
      markers.push({ x, y, id: r.id })
      c.save()
      c.translate(x, y)
      c.rotate(top.yaw - v.yaw)
      c.fillStyle = '#ffe69c55'
      c.beginPath()
      c.moveTo(0, 0)
      c.arc(0, 0, 55, -pi / 2 - 0.46, -pi / 2 + 0.46)
      c.fill()
      c.rotate(v.yaw - top.yaw)
      c.fillStyle = r === selectedRig() ? '#94ebcd' : '#ffe197'
      c.beginPath()
      c.roundRect(-13, -11, 26, 22, 6)
      c.fill()
      c.fillStyle = '#102222'
      c.textAlign = 'center'
      c.font = 'bold 13px system-ui'
      c.fillText(r.tag, 0, 5)
      c.restore()
    }
  }

  let filterId = '',
    filterSig = null,
    tuning = null
  const cameraKey = (s) => s.rigId || s.angle || '手持'
  function filteredShots() {
    const counts = new Map()
    for (const s of data.shots) {
      const uid = cameraKey(s)
      if (!counts.has(uid)) counts.set(uid, { name: s.angle || '手持', uid, n: 0 })
      counts.get(uid).n++
    }
    if (!counts.has(filterId)) filterId = ''
    const options = [...counts.values()].sort((a, b) =>
      a.name === '手持'
        ? 1
        : b.name === '手持'
          ? -1
          : a.name.localeCompare(b.name, 'zh', { numeric: true }),
    )
    const sig = JSON.stringify(options)
    if (sig !== filterSig) {
      filterSig = sig
      $('camList').replaceChildren(
        ...options.map(({ uid, name, n }) => {
          const b = document.createElement('button')
          b.dataset.camera = uid
          b.title = name + ' · ' + n + ' 条'
          b.innerHTML = '<b></b><span></span>'
          b.firstChild.textContent = name.replace('机位 ', '')
          b.lastChild.textContent = n
          b.onclick = () => {
            selectFilter(uid)
            b.scrollIntoView({ inline: 'nearest', block: 'nearest' })
          }
          return b
        }),
      )
    }
    $('allCams').setAttribute('aria-pressed', !filterId)
    for (const b of $('camList').children)
      b.setAttribute('aria-pressed', filterId === b.dataset.camera)
    show('filters', !!data.shots.length)
    show('expandCams', options.length > 3)
    return filterId ? data.shots.filter((s) => cameraKey(s) === filterId) : data.shots
  }
  $('expandCams').onclick = () => {
    const on = $('filters').classList.toggle('allOptions')
    txt('expandCams', on ? '⌃' : '⌄')
    $('expandCams').title = on ? '收起机位' : '展开机位'
    $('expandCams').setAttribute('aria-label', $('expandCams').title)
  }
  function selectFilter(uid) {
    filterId = uid
    drawTiles()
  }
  $('allCams').onclick = () => selectFilter('')
  $('camList').addEventListener(
    'wheel',
    (e) => {
      const c = e.currentTarget
      if (c.scrollWidth <= c.clientWidth || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return
      e.preventDefault()
      c.scrollLeft += e.deltaY
    },
    { passive: false },
  )

  // Adjust offsets in the original lens coordinate system. The session never edits a live rig.
  const neutral = () => ({ x: 0, y: 0, z: 0, yaw: 0, pitch: 0, f: 0, ax: 0, ay: 0 })
  const closeTime = (a, b) => Math.abs(a - b) < 0.0049
  const atPoint = () => tuning.points.find((k) => closeTime(k.t, t))
  const stamp = (at) => (at - shot.a).toFixed(2) + ' s'
  const position = (at) => 100 * clamp((at - shot.a) / (shot.b - shot.a), 0, 1) + '%'
  function isMovingLens(s) {
    if (s.photo) return false
    const first = s.keys[0]
    return !!s.orbit || s.keys.some((k) => fields.some((f) => Math.abs(k[f] - first[f]) > 1e-5))
  }
  const pointEdit = (q) => !q.whole && (q.moving || q.points.length > 0)
  // The shape of a cubic is determined by the two poses and their velocities.
  // Keep velocities in local units per second so a split preserves easing and framing.
  function knotRate(list, i) {
    const k = list[i]
    if (!k?.rate) return { ...neutral(), ...cornerVelocity(list, i) }
    const v = { ...k.rate }
    const r = k.round ?? 1
    for (const f of ['x', 'y', 'z']) v[f] = v[f] * r + (k.baseRate?.[f] || 0) * (r - 1)
    return v
  }
  // A first edit on a recorded path leaves its unedited start and finish in place.
  // Implicit endpoints are only needed for the two exterior spans.
  function pathEnds(list, at) {
    const a = list[0],
      b = list.at(-1)
    if (a?.onPath && at < a.t && a.t > shot.a) return [{ ...neutral(), t: shot.a }, ...list]
    if (b?.onPath && at > b.t && b.t < shot.b) return [...list, { ...neutral(), t: shot.b }]
    return list
  }
  function splitPoint(q, at, viaMap = false) {
    const list = pathEnds(q.points, at)
    const k = { ...neutral(), t: at },
      value = motionAt(list, at)
    if (q.points.some((p) => p.onPath) || (viaMap && !list.length)) k.onPath = true
    for (const f of fields) k[f] = value[f]
    const i = list.findIndex((p) => p.t > at)
    if (i > 0 || (i === 0 && q.moving && at > shot.a)) {
      const a = list[i - 1] || { ...neutral(), t: shot.a },
        b = list[i]
      const dt = b.t - a.t,
        u = (at - a.t) / dt
      const m = knotRate(list, i - 1),
        n = knotRate(list, i)
      // A rounded neighbour used to derive its direction from the old chord.
      for (const j of [i - 1, i]) {
        const p = list[j]
        if (!p?.round || p.rate) continue
        const v = cornerVelocity(list, j)
        p.rate = { ...neutral(), x: v.x / p.round, y: v.y / p.round, z: v.z / p.round }
      }
      k.rate = neutral()
      for (const f of fields) {
        const d = f === 'yaw' ? delta(a[f], b[f]) : b[f] - a[f]
        k.rate[f] =
          (6 * u * (1 - u) * d) / dt + (1 - u) * (1 - 3 * u) * m[f] + u * (3 * u - 2) * n[f]
      }
    }
    if ((q.moving || q.raw.follow) && at > shot.a && at < shot.b) {
      // Offsets ride on a moving base. Preserve its velocity at 100%, and
      // subtract it at 0% so sharpening an inserted point also works on a follow.
      const h = Math.min(0.001, at - shot.a, shot.b - at)
      const sample = (time) => resolve(q.raw, time, baseAt(q.raw, time))
      const l = sample(at - h),
        r = sample(at + h)
      const angle = heading(q.raw, at) + (q.raw.orbit ? orbit(q.raw, at) : 0)
      const v = vec(r.x - l.x, r.y - l.y, r.z - l.z)
        .multiplyScalar(0.5 / h)
        .applyAxisAngle(vec(0, 1, 0), -angle)
      k.baseRate = { x: v.x, y: v.y, z: v.z }
      k.rate ??= neutral()
    }
    if (k.rate) k.round = 1
    return k
  }
  function motionAt(list, at) {
    if (!list.length) return neutral()
    list = pathEnds(list, at)
    const i = list.findIndex((k) => k.t >= at)
    if (i < 0) return list.at(-1)
    if (i === 0 && !tuning.moving) return list[0]
    const a = list[i - 1] || { ...neutral(), t: shot.a },
      b = list[i]
    if (b.t === at || b.t === a.t) return b
    const dt = b.t - a.t,
      u = clamp((at - a.t) / dt, 0, 1)
    // P1 and P2 are the two Bezier handles. Scale by each segment's own
    // duration so unevenly spaced keys still have a shared velocity at the join.
    const m = knotRate(list, i - 1),
      n = knotRate(list, i),
      pose = {}
    for (const f of fields) {
      const p0 = a[f],
        p3 = f === 'yaw' ? p0 + delta(p0, b[f]) : b[f]
      const p1 = p0 + (m[f] * dt) / 3,
        p2 = p3 - (n[f] * dt) / 3
      pose[f] = bezierCoordinate(p0, p1, p2, p3, u)
    }
    return pose
  }
  function offsetPose(q, at, list = q.points) {
    const p = baseAt(q.raw, at),
      v = motionAt(list, at)
    for (const k of fields) p[k] += q.all[k] + v[k]
    return p
  }
  function mergePoint(list, p) {
    return list
      .filter((k) => !closeTime(k.t, p.t))
      .concat(p)
      .sort((a, b) => a.t - b.t)
  }
  // Preserve the original curve and each eased adjustment in one editable key track.
  function bakeFraming(q) {
    const list = q.points
    const pose = (at) => offsetPose(q, at)
    if (!list.length) {
      shot.keys = q.raw.keys.map((k) => ({ ...k, ...pathKey(pose(k.t), k.t) }))
      shot.soft = q.raw.soft
      return
    }
    const times = [
      ...new Set([shot.a, shot.b, ...q.raw.keys.map((k) => k.t), ...list.map((k) => k.t)]),
    ].sort((a, b) => a - b)
    shot.keys = times.map((at, i) => {
      const k = pathKey(pose(at), at)
      if (i + 1 < times.length) k.shape = splitShape(q.raw, at, times[i + 1], pose)
      return k
    })
    shot.soft = true
  }
  function loadBaseline() {
    const q = tuning
    q.raw = q.fixed ? { ...fresh(q.fixed, q.fixed.hide), a: q.origin.a, b: q.origin.b } : q.origin
    if (q.fixed) q.raw.keys[0].t = q.origin.a
    if (q.binding) q.raw = q.binding
    q.moving = isMovingLens(q.raw)
    shot = copy(q.origin)
    if (q.fixed) {
      delete shot.raw
      delete shot.turns
      Object.assign(shot, q.raw, { orbit: false, rig: '', local: false, fit: false })
    }
    if (q.binding) Object.assign(shot, copy(q.binding))
  }
  function tuneStart() {
    if (!inReview() || tuning || busy()) return
    stop()
    const saved = data.shots.find((v) => v.id === opened),
      prev = copy(saved.framing)
    const origin = prev ? { ...prev.origin, image: saved.image } : copy(saved)
    tuning = {
      saved,
      origin,
      fixed: prev?.fixed,
      binding: prev?.binding,
      points: prev?.points || [],
      all: prev?.all || neutral(),
      whole: false,
      stack: [],
      compare: false,
    }
    loadBaseline()
    if (shot.photo || t >= shot.b - 0.025) t = shot.a
    $('tuneMore').open = false
    ui()
  }
  function finishTune(keep) {
    if (!tuning || (keep && tuning.pending)) return
    if ($('tunePanel').classList.contains('mapLarge')) toggleMap()
    const q = tuning
    stop()
    if (keep) {
      const index = data.shots.findIndex((v) => v.id === opened)
      if (index < 0) return
      loadBaseline()
      if (
        q.fixed ||
        q.binding ||
        q.points.length ||
        fields.some((f) => Math.abs(q.all[f]) > 1e-8)
      ) {
        bakeFraming(q)
        const { image, ...origin } = q.origin
        shot.framing = { origin, points: q.points, all: q.all, fixed: q.fixed, binding: q.binding }
      }
      shot.version = id()
      shot.image = capture(shot, shot.a)
      tuning = null
      data.shots[index] = copy(shot)
      tileKey = ''
      feedIds = ''
      editing = null
      if (save() === false) {
        data.shots[index] = q.saved
        tuning = q
        ui()
        note('本机空间不足，未保存。请先处理存储空间，或取消本次调整。')
        return
      }
      history.push({ retouched: q.saved })
      if (history.length > 24) history.shift()
    } else {
      shot = copy(q.saved)
      tuning = null
    }
    for (const k of ['seek', 'back', 'play']) $(k).disabled = false
    ui()
    if (keep) {
      $('tiles').querySelector('.selected')?.scrollIntoView({ block: 'nearest' })
      note('已保存 · 仅更新 ' + shot.name)
    }
  }
  function undoRetouch(v) {
    const index = data.shots.findIndex((a) => a.id === v.id)
    if (index < 0) return
    stop()
    data.shots[index] = v
    if (inReview() && opened === v.id) shot = copy(v)
    if (material?.id === v.id) material = v
    tileKey = ''
    feedIds = ''
    save()
    ui()
    note('已撤销对 ' + v.name + ' 的调整')
  }
  function undoState() {
    const q = tuning
    q.stack.push(
      copy({
        all: q.all,
        points: q.points,
        pending: q.pending,
        pendingPath: q.pendingPath,
        whole: q.whole,
        fixed: q.fixed,
        binding: q.binding,
        t,
      }),
    )
    if (q.stack.length > 50) q.stack.shift()
  }
  function undoFrame() {
    const q = tuning
    if (!q.stack.length) return
    const v = q.stack.pop()
    t = v.t
    delete v.t
    Object.assign(q, v)
    q.zoomAt = 0
    stop()
    loadBaseline()
    ui()
  }
  function locateFrame(at) {
    if (tuning.pending) return
    stop()
    t = clamp(at, shot.a, shot.b)
    ui()
  }
  function kindOf(q) {
    if (shot.photo) return '照片'
    if (q.fixed && !q.binding) return '已固定视角'
    if (q.raw.orbit) return '环绕镜头'
    if (q.moving) return q.raw.follow ? '跟拍运镜' : '原始运镜'
    if (q.raw.follow) return '跟拍 · ' + subjectName(q.raw.follow)
    return q.raw.look ? '看向 · ' + subjectName(q.raw.look) : '固定镜头'
  }
  function tuneUI() {
    const q = tuning,
      active = !!q
    if (!q) {
      $('tunePanel').classList.remove('mapLarge')
      document.body.classList.remove('lensPicking')
    }
    document.body.classList.toggle('tuning', active)
    show('tunePanel', active)
    show('tune', inReview() && !active)
    for (const k of ['keepTune', 'cancelTune', 'seeRaw']) show(k, active)
    show('tuneTrack', active && !shot?.photo)
    if (inReview()) label('play', running ? 'Pause' : 'Play', running ? '暂停' : '播放')
    if (!q) return
    q.preview = null
    for (const k of [
      'quickAdd',
      'single',
      'timerBox',
      'leaveReview',
      'undo',
      'clay',
      'choices',
      'shelf',
      'newTake',
    ])
      show(k, false)
    for (const k of ['film', 'edit']) $(k).disabled = true
    show('hint', true)
    txt('hint', dragHint(q.raw) + ' · 右键平移升降 · 滚轮变焦 · WASD 移动 · Q / E 升降')
    txt('sourceKind', kindOf(q))
    txt('tuneTag', shot.angle || '手持')
    $('frameSec').max = shot.b - shot.a
    if (!shot.photo) buildTrack(q)
    updateControls()
  }
  function updateControls() {
    const q = tuning,
      pending = !!q.pending
    for (const k of ['seek', 'back', 'play', 'keepTune']) $(k).disabled = pending
    $('undoTune').disabled = !q.stack.length
    $('frameLine').classList.toggle('locked', pending)
    $('pointLayer').inert = pending || q.whole
    show('dropView', pending)
    show('endOffset', q.whole)
    show('offsetAll', !q.whole && !shot.photo && !pending && (q.moving || q.points.length > 0))
    show(
      'holdView',
      !shot.photo &&
        !pending &&
        !q.whole &&
        (q.moving || q.raw.follow || q.raw.look || q.points.length),
    )
    $('tuneMore').hidden = q.whole
    $('pinView').classList.toggle('ready', pending)
    syncTargetUI(q)
    tuneClock()
  }
  function tuneClock() {
    const q = tuning
    if (!q) return
    const lens = viewPose(),
      k = atPoint(),
      pending = q.pending
    const height = lens.y - groundY(lens.x, lens.z)
    $('lensHeight').value = heightStep(height)
    $('lensHeight').setAttribute('aria-valuetext', height.toFixed(1) + ' 米')
    txt('lensMeters', height.toFixed(1) + ' m')
    $('focal').value = lens.f
    txt('mm', lens.f.toFixed(1) + ' mm')
    const modeText = q.whole
      ? '整体调整'
      : q.points.length > 1 || q.points[0]?.onPath
        ? '运镜'
        : q.points.length
          ? '已固定构图'
          : q.moving
            ? '原始运镜'
            : shot.photo
              ? '照片'
              : '整段构图'
    txt('badge', q.compare ? '原片' : running ? '预览中' : pending ? '构图待确认' : modeText)
    syncRoundUI(q, k)
    if (shot.photo) return
    txt('clock', stamp(t) + ' / ' + stamp(shot.b))
    const track = $('frameLine'),
      pts = q.points
    const pos = position(t)
    $('timeHead').style.left = pos
    show('trialPoint', !!pending)
    $('trialPoint').style.left = pos
    for (const [i, b] of Array.from($('pointLayer').children).entries()) {
      b.classList.toggle('picked', pts[i] === k)
      b.classList.toggle(
        'mapFocus',
        !q.pointDrag && !q.pending && !q.picking && pts[i].t === q.hoverAt,
      )
      b.classList.toggle('replacing', !!pending && pts[i] === k)
    }
    const left = pts.findLast((v) => v.t < t - 0.0049),
      right = pts.find((v) => v.t > t + 0.0049)
    const path = $('spanPath')
    const first = q.moving || pts[0]?.onPath ? shot.a : (pts[0]?.t ?? shot.a),
      last = pts.at(-1)?.onPath ? shot.b : (pts.at(-1)?.t ?? shot.b)
    path.style.left = position(pending ? Math.min(first, t) : first)
    path.style.right = 100 - parseFloat(position(pending ? Math.max(last, t) : last)) + '%'
    track.classList.toggle(
      'linked',
      !!(pending || pts.length > 1 || pts[0]?.onPath || (q.moving && pts.length)),
    )
    track.classList.toggle('pending', !!pending)
    show('pinView', !q.whole && (!k || !!pending || running))
    show('frameTools', !!k && !pending && !running && !q.whole)
    if (k && document.activeElement !== $('frameSec'))
      $('frameSec').value = +(k.t - shot.a).toFixed(2)
    txt('pinText', pending ? (k ? '更新此点' : '确认构图') : '固定当前构图')
    let hint
    if (q.preview) hint = '点黄线添加构图点，按住直接拖动'
    else if (q.pointDrag?.moved) hint = '正在移动 ' + stamp(t) + ' 的机位 · Esc 取消'
    else if (q.whole) hint = '移动画面会调整整条运镜'
    else if (pending)
      hint = k
        ? '更新 ' + stamp(t) + ' 的构图'
        : left
          ? '从 ' + stamp(left.t) + ' 过渡到这里'
          : right
            ? '从这里过渡到 ' + stamp(right.t)
            : '确认后叠加到原运镜'
    else if (running) hint = '暂停后可以调整当前构图'
    else if (k)
      hint = pts.length === 1 ? '点另一个时间，调画面做运镜' : '拖动画面修改，拖动菱形改时间'
    else if (!pointEdit(q)) hint = '直接调整整段 · 做运镜先固定起点'
    else if (pts.length === 1) hint = '在这里调画面，和已固定的构图连成运镜'
    else if (pts.length) hint = '点菱形修改，或在这里调整画面加点'
    else hint = '保留原运镜，在当前时间调画面加点'
    txt('meaning', hint)
  }
  function buildTrack(q) {
    const area = $('pointLayer')
    area.replaceChildren(
      ...q.points.map((k) => {
        const b = document.createElement('button')
        b.style.left = position(k.t)
        b.title = stamp(k.t) + ' · 点击定位，拖动改时间'
        b.setAttribute('aria-label', '构图点 ' + stamp(k.t))
        b.onpointerdown = (e) => startMarker(e, k)
        b.onclick = (e) => {
          if (!e.detail) locateFrame(k.t)
        }
        return b
      }),
    )
    const ticks = Math.min(6, Math.max(2, Math.round(shot.b - shot.a)))
    $('timeTicks').replaceChildren(
      ...Array.from({ length: ticks + 1 }, (_, i) => {
        const s = document.createElement('span')
        s.textContent = +((i * (shot.b - shot.a)) / ticks).toFixed(2) + 's'
        s.style.left = (i / ticks) * 100 + '%'
        return s
      }),
    )
    $('ribbon').classList.toggle('moving', q.moving)
  }
  function timeUnder(e) {
    const rect = $('ribbon').getBoundingClientRect()
    return mix(shot.a, shot.b, clamp((e.clientX - rect.left) / rect.width, 0, 1))
  }
  function startMarker(e, k) {
    if (tuning.pending || tuning.whole || !e.isPrimary) return
    e.preventDefault()
    e.stopPropagation()
    stop()
    t = k.t
    const b = e.currentTarget,
      i = tuning.points.indexOf(k),
      start = e.clientX,
      from = k.t
    b.setPointerCapture(e.pointerId)
    let changed = false
    b.onpointermove = (ev) => {
      if (!b.hasPointerCapture(ev.pointerId)) return
      if (!changed && Math.abs(ev.clientX - start) < 4) return
      if (!changed) {
        undoState()
        changed = true
      }
      const d = ((ev.clientX - start) / $('ribbon').clientWidth) * (shot.b - shot.a)
      const lo = i ? tuning.points[i - 1].t + 0.005 : shot.a,
        hi = tuning.points[i + 1] ? tuning.points[i + 1].t - 0.005 : shot.b
      t = k.t = clamp(shot.a + Math.round((from + d - shot.a) * 100) / 100, lo, hi)
      b.style.left = position(t)
      dirty = true
    }
    b.onlostpointercapture = () => {
      b.onpointermove = null
      ui()
    }
    dirty = true
  }
  $('frameLine').onpointerdown = (e) => {
    if (tuning.pending || !e.isPrimary) return
    e.preventDefault()
    stop()
    const el = e.currentTarget
    el.setPointerCapture(e.pointerId)
    const seek = (ev) => {
      t = timeUnder(ev)
      dirty = true
    }
    seek(e)
    el.onpointermove = seek
    el.onlostpointercapture = () => {
      el.onpointermove = null
      ui()
    }
  }
  $('frameLine').onkeydown = (e) => {
    if (tuning.pending) return
    if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) {
      e.preventDefault()
      locateFrame(
        e.key === 'Home'
          ? shot.a
          : e.key === 'End'
            ? shot.b
            : t + (e.key === 'ArrowLeft' ? -0.05 : 0.05),
      )
    }
  }
  function pushPoint() {
    const q = tuning
    if (q.whole || shot.photo) return
    const k = atPoint()
    if (k && !q.pending) return locateFrame(k.t)
    stop()
    const v = q.pending,
      path = q.pendingPath || q.points
    if (q.pending) {
      q.pendingPath = null
      q.stack.length = Math.min(q.stack.length, q.beforePending ?? q.stack.length)
      q.pending = null
    }
    undoState()
    q.points = mergePoint(path, v || splitPoint(q, t))
    q.whole = false
    q.zoomAt = 0
    ui()
  }
  function deletePoint() {
    const q = tuning,
      k = atPoint()
    if (!k || q.pending || q.whole) return
    undoState()
    stop()
    q.points = q.points.filter((p) => p !== k)
    ui()
  }
  function retimeFrame() {
    const k = atPoint(),
      val = $('frameSec').valueAsNumber,
      next = shot.a + val
    if (!k) return
    if (
      !Number.isFinite(val) ||
      val < 0 ||
      next > shot.b + 0.00001 ||
      tuning.points.some((p) => p !== k && closeTime(p.t, next))
    ) {
      $('frameSec').value = +(k.t - shot.a).toFixed(2)
      note('请选择片段内未占用的时间')
      return
    }
    undoState()
    stop()
    t = k.t = next
    tuning.points.sort((a, b) => a.t - b.t)
    ui()
  }
  function startAdjustment() {
    if (tuning.compare) return false
    if (running) {
      running = false
      ui()
    }
    undoState()
    $('undoTune').disabled = false
    return true
  }
  function tweak(change) {
    const q = tuning
    if (!q || q.compare || !Object.values(change).some((v) => Math.abs(v) > 1e-8)) return
    let dst = q.all
    if (pointEdit(q)) {
      if (!q.pending) {
        const k = atPoint()
        if (k) t = k.t
        q.beforePending = Math.max(0, q.stack.length - 1)
        if (k) q.pending = copy(k)
        else if (canRound(q) || change.ax || change.ay || (change.y && !change.x && !change.z)) {
          // Split a private copy so cancelling leaves both adjacent round handles intact.
          q.pendingPath = copy(q.points)
          q.pending = splitPoint({ ...q, points: q.pendingPath }, t, true)
        } else q.pending = { ...motionAt(q.points, t), t, rate: undefined, round: 0 }
        updateControls()
      }
      dst = q.pending
    }
    // A newly authored turn in screen space should ease to the new value
    // instead of inheriting a tangent pointing past it from the original split.
    if (dst.rate) for (const axis of ['ax', 'ay']) if (change[axis]) dst.rate[axis] = 0
    for (const k of fields) dst[k] += change[k] || 0
    if (change.f) {
      const p = offsetPose(q, t, q.pending ? [q.pending] : q.points)
      dst.f += clamp(p.f, 8, 150) - p.f
    }
    dirty = true
  }
  function tunedPose(q, at) {
    const list = q.pending ? mergePoint(q.pendingPath || q.points, q.pending) : q.points
    return resolve(q.raw, at, offsetPose(q, at, list))
  }
  function tunePose() {
    const q = tuning
    return q.compare ? resolve(q.origin, t) : tunedPose(q, t)
  }
  function tuneDown(e) {
    if (tuning.compare || !e.isPrimary) return
    e.preventDefault()
    C.setPointerCapture(e.pointerId)
    tuning.drag = { x: e.clientX, y: e.clientY, shift: e.shiftKey || e.button === 2 }
  }
  function tuneMove(e) {
    const g = tuning.drag
    if (!g || !C.hasPointerCapture(e.pointerId)) return
    const dx = e.clientX - g.x,
      dy = e.clientY - g.y
    if (!g.moved) {
      if (Math.hypot(dx, dy) < 2 || !startAdjustment()) return
      g.moved = true
    }
    g.x = e.clientX
    g.y = e.clientY
    const s = tuning.raw
    if (g.shift || boundCamera(s))
      tweak(dragShift(s, tunePose(), dx / C.clientWidth, dy / C.clientHeight, g.shift))
    else {
      const before = tunePose(),
        after = { ...before }
      turnView(after, dx / C.clientWidth, dy / C.clientHeight)
      tweak({ yaw: after.yaw - before.yaw, pitch: after.pitch - before.pitch })
    }
  }
  function zoomTune(e) {
    const now = performance.now()
    if ((!tuning.zoomAt || now - tuning.zoomAt > 320) && !startAdjustment()) return
    tuning.zoomAt = now
    const f = tunePose().f
    tweak({ f: clamp(f * zoomFactor(e), 8, 150) - f })
  }
  function tuneKeys(e) {
    if (document.querySelector('dialog[open]')) return
    const k = e.key.toLowerCase()
    if (tuning.pointDrag) {
      e.preventDefault()
      if (k === 'escape' || (k === 'z' && (e.metaKey || e.ctrlKey))) releasePoint(tuning, true)
      return
    }
    const h = tuning.preview
    if (k === 'tab' && h?.choices.length > 1) {
      e.preventDefault()
      h.index = (h.index + (e.shiftKey ? -1 : 1) + h.choices.length) % h.choices.length
      h.m = h.choices[h.index]
      dirty = true
      return
    }
    if (k === 'escape' && tuning.picking) {
      e.preventDefault()
      tuning.picking = ''
      ui()
      return
    }
    if (k === 'escape' && $('tunePanel').classList.contains('mapLarge')) {
      e.preventDefault()
      toggleMap()
      return
    }
    if (tuning.picking) return
    if (k === 'escape') {
      e.preventDefault()
      return tuning.pending ? dropPending() : cancelTune()
    }
    if (e.target.id === 'frameSec') return
    if (k === 'delete' || k === 'backspace') {
      e.preventDefault()
      if (!e.repeat) deletePoint()
      return
    }
    if (k === 'enter' && tuning.pending) {
      e.preventDefault()
      pushPoint()
      return
    }
    if (e.ctrlKey || e.metaKey) {
      if (k === 'z') {
        e.preventDefault()
        undoFrame()
      }
      return
    }
    if (k === ' ') {
      e.preventDefault()
      if (!e.repeat && !tuning.pending && !shot.photo) toggle()
      return
    }
    if (k.length !== 1 || !'wasdqe'.includes(k)) return
    e.preventDefault()
    if (!keys.size && !startAdjustment()) return
    keys.add(k)
  }
  function driveTune(dt) {
    if (!keys.size || running || tuning.compare) return
    const x = axis('d', 'a'),
      y = axis('e', 'q'),
      z = axis('w', 's')
    const d = (dt * 2.5) / (Math.hypot(x, y, z) || 1)
    tweak(cameraShift(tuning.raw, tunePose(), x * d, y * d, z * d))
  }
  function cancelTune() {
    if (tuning.stack.length || tuning.pending)
      ask('放弃这次调整？', '素材将保留上次保存的画面。', () => finishTune(false))
    else finishTune(false)
  }
  $('tune').onclick = tuneStart
  $('cancelTune').onclick = cancelTune
  $('keepTune').onclick = () => finishTune(true)
  function dropPending() {
    if (!tuning.pending) return
    tuning.pendingPath = null
    tuning.pending = null
    tuning.stack.length = Math.min(tuning.stack.length, tuning.beforePending ?? 0)
    tuning.zoomAt = 0
    keys.clear()
    ui()
  }
  $('pinView').onclick = pushPoint
  $('delFrame').onclick = deletePoint
  $('frameSec').onchange = retimeFrame
  $('dropView').onclick = dropPending
  $('undoTune').onclick = undoFrame
  function rebase(fixed) {
    undoState()
    stop()
    Object.assign(tuning, {
      pending: null,
      points: [],
      all: neutral(),
      whole: false,
      fixed,
      binding: null,
      zoomAt: 0,
    })
    $('tuneMore').open = false
    loadBaseline()
    ui()
  }
  $('resetTune').onclick = () => rebase(null)
  $('holdView').onclick = () => rebase({ ...tunePose(), hide: shot.hide })
  $('offsetAll').onclick = () => {
    stop()
    tuning.whole = true
    $('tuneMore').open = false
    ui()
  }
  $('endOffset').onclick = () => {
    tuning.whole = false
    ui()
  }
  // Allocate most of the short slider to low shots. The top still reaches 180 m.
  const heightStep = (h) => (h <= 10 ? h * 10 : h <= 30 ? 100 + (h - 10) * 2 : 140 + (h - 30) / 3)
  const stepHeight = (n) => (n <= 100 ? n / 10 : n <= 140 ? 10 + (n - 100) / 2 : 30 + (n - 140) * 3)
  const heightControl = $('lensHeight')
  heightControl.onpointerdown = () => {
    if (running) {
      running = false
      ui()
    }
  }
  heightControl.oninput = () => {
    const q = tuning
    if (!q || q.compare || q.picking) return
    const p = tunePose(),
      floor = groundY(p.x, p.z)
    const desired = Math.min(180, floor + stepHeight(heightControl.valueAsNumber))
    if (!q.slidingHeight) {
      if (!startAdjustment()) return
      q.slidingHeight = true
    }
    tweak({ y: desired - p.y })
  }
  heightControl.onchange =
    heightControl.onblur =
    heightControl.onpointercancel =
      () => {
        if (tuning) tuning.slidingHeight = false
      }
  $('focal').onpointerdown = startAdjustment
  $('focal').oninput = (e) => {
    const f = +e.target.value
    if (!e.target.matches(':active')) startAdjustment()
    tweak({ f: f - tunePose().f })
  }
  $('seeRaw').onpointerdown = (e) => {
    e.preventDefault()
    e.currentTarget.setPointerCapture(e.pointerId)
    tuning.compare = true
    dirty = true
  }
  $('seeRaw').onlostpointercapture = () => {
    if (tuning) {
      tuning.compare = false
      dirty = true
    }
  }

  // Use the live set's floor plan. Dragging the lens changes its local offset, including on a following rig.
  const lensMap = $('lensMap')
  // Sample the projected playback curve, including the original hand-held keys.
  // Each segment retains its source times even when the camera doubles back.
  function buildLensPath(q, pose) {
    const raw = q.compare ? q.origin : q.raw
    const times = new Set([shot.a, shot.b, ...q.points.map((k) => k.t), ...(q.pending ? [t] : [])])
    for (const k of [...raw.keys, ...(raw.turns || [])])
      if (k.t > shot.a && k.t < shot.b) times.add(k.t)
    const frames = linked(raw)?.frames
    if (frames) {
      const stride = Math.ceil(frames.length / 360) || 1
      for (let i = 0; i < frames.length; i += stride) {
        const at = frames[i].t
        if (at > shot.a && at < shot.b) times.add(at)
      }
    }
    const list = [...times].sort((a, b) => a - b),
      path = []
    for (let i = 1; i < list.length; i++) {
      const a = list[i - 1],
        b = list[i],
        count = Math.max(list.length < 35 ? 10 : 2, Math.ceil((120 * (b - a)) / (shot.b - shot.a)))
      for (let j = 0; j < count; j++) {
        const at = mix(a, b, j / count)
        path.push({ ...pose(at), at })
      }
    }
    path.push({ ...pose(shot.b), at: shot.b })
    return path
  }
  function pathHit(q, x, y, radius) {
    if (!q.canInsert || q.pending || q.whole || q.compare || q.picking || shot.photo) return
    const path = q.screenPath,
      near = []
    let best
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1],
        b = path[i],
        dx = b.x - a.x,
        dy = b.y - a.y,
        d2 = dx * dx + dy * dy
      if (d2 < 1e-10) {
        best = null
        continue
      }
      const u = clamp(((x - a.x) * dx + (y - a.y) * dy) / d2, 0, 1)
      const d = Math.hypot(a.x + u * dx - x, a.y + u * dy - y)
      if (d > radius) {
        best = null
        continue
      }
      if (!best) {
        best = { d: Infinity }
        near.push(best)
      }
      if (d < best.d) Object.assign(best, { d, i })
    }
    // Refine on the actual camera motion. A fraction of a chord is not a time fraction.
    const { scale } = q.mapLens,
      w = lensMap.clientWidth,
      h = lensMap.clientHeight
    const items = []
    for (const { i } of near) {
      const sample = (at) => {
        const p = tunedPose(q, at),
          px = w / 2 + (p.x - host.cx) * scale,
          py = h / 2 + (p.z - host.cz) * scale
        return { at, x: px, y: py, d: Math.hypot(px - x, py - y) }
      }
      let lo = path[i - 1].at,
        hi = path[i].at
      for (let j = 0; j < 22; j++) {
        const l = mix(lo, hi, 1 / 3),
          r = mix(lo, hi, 2 / 3)
        if (sample(l).d < sample(r).d) hi = r
        else lo = l
      }
      const m = sample((lo + hi) / 2)
      if (m.d <= radius && !q.points.some((k) => closeTime(k.t, m.at))) items.push(m)
    }
    if (!items.length) return
    const min = Math.min(...items.map((m) => m.d))
    const choices = items
      .filter((m) => m.d < min + 1.6)
      .sort((a, b) => Math.abs(a.at - t) - Math.abs(b.at - t))
    const prev = q.preview
    const index =
      prev && Math.hypot(x - prev.x, y - prev.y) < 2
        ? Math.max(
            0,
            choices.findIndex((m) => Math.abs(m.at - prev.m.at) < 0.08),
          )
        : 0
    return { kind: 'path', x, y, choices, index, m: choices[index] }
  }
  function paintPathTime(q, c, w, h) {
    const hit = q.preview,
      m = hit.m,
      extra = hit.choices.length > 1 ? '  Tab 换段' : ''
    const label = stamp(m.at) + extra
    c.save()
    c.font = '600 12px system-ui'
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    const r = Math.ceil(c.measureText(label).width / 2) + 9
    const x = clamp(m.x, r + 4, w - r - 4),
      y = m.y < 42 ? m.y + 27 : m.y - 28
    c.fillStyle = '#ffe2a0'
    c.strokeStyle = '#192821'
    c.lineWidth = 1.5
    c.beginPath()
    c.arc(m.x, m.y, 8, 0, pi * 2)
    c.fill()
    c.stroke()
    line(
      c,
      [
        { x: m.x - 3.5, y: m.y },
        { x: m.x + 3.5, y: m.y },
      ],
      '#172524',
      1.6,
    )
    line(
      c,
      [
        { x: m.x, y: m.y - 3.5 },
        { x: m.x, y: m.y + 3.5 },
      ],
      '#172524',
      1.6,
    )
    c.fillStyle = '#122421'
    c.strokeStyle = '#f5cf80'
    c.lineWidth = 1
    c.beginPath()
    c.roundRect(x - r, y - 11, 2 * r, 22, 6)
    c.fill()
    c.stroke()
    c.fillStyle = '#ffe2a0'
    c.fillText(label, x, y)
    c.restore()
  }
  function insertOnPath(q, e, m) {
    if (q.points.some((k) => closeTime(k.t, m.at))) return
    undoState()
    q.points = mergePoint(q.points, splitPoint(q, m.at, true))
    grabPoint(q, e, m)
    q.pointDrag.insert = true
  }
  function drawLensMap(ps, v) {
    const c = surface(lensMap)
    if (!c) return
    const q = tuning,
      w = lensMap.clientWidth,
      h = lensMap.clientHeight
    const pose = (at) => (q.compare ? resolve(q.origin, at) : tunedPose(q, at))
    const path = buildLensPath(q, pose)
    const scale =
      q.pointDrag?.scale ||
      q.arcDrag?.scale ||
      q.mapDrag?.scale ||
      Math.min(w / 25, h / 20) /
        Math.max(
          1,
          ...path.map((p) => Math.max(Math.abs(p.x - host.cx) / 11, Math.abs(p.z - host.cz) / 8.5)),
        )
    const pt = (p) => ({ x: w / 2 + (p.x - host.cx) * scale, y: h / 2 + (p.z - host.cz) * scale })
    drawLayout(c, w, h, pt, scale)
    q.screenPath = path.map((p) => ({ ...pt(p), at: p.at }))
    q.canInsert =
      !shot.photo &&
      q.screenPath.some((p) => Math.hypot(p.x - q.screenPath[0].x, p.y - q.screenPath[0].y) > 1)
    line(c, q.screenPath, '#141e1e', 4)
    line(c, q.screenPath, '#f5d284', 2)
    routes(c, pt, ps, true)
    if (box.visible) dot(c, pt(box.position), '#ff7957', 4)
    q.mapPins = q.compare ? [] : q.points.map((k) => ({ ...pt(pose(k.t)), at: k.t }))
    for (const m of q.mapPins) dot(c, m, '#97efd7', 6)
    if (q.raw.look && !q.compare && target(q.raw.look, t))
      line(c, [pt(v), pt(target(q.raw.look, t))], '#fff5b4', 1, [3, 4])
    const u = pt(v)
    q.mapLens = { ...u, scale }
    // At a new time the lens may still sit exactly on a previous knot.
    // Keep the yellow camera available for composing the next point.
    q.covered =
      !q.picking &&
      !q.pending &&
      !q.whole &&
      !q.compare &&
      !atPoint() &&
      q.mapPins.find((m) => Math.hypot(m.x - u.x, m.y - u.y) < 2)
    c.save()
    c.translate(u.x, u.y)
    c.rotate(-v.yaw)
    c.fillStyle = '#ffde8090'
    c.beginPath()
    c.moveTo(0, 0)
    const angle = Math.atan(18 / v.f)
    c.arc(0, 0, Math.min(58, 6 * scale), -pi / 2 - angle, -pi / 2 + angle)
    c.fill()
    c.fillStyle = '#ffdf8b'
    c.strokeStyle = '#252017'
    c.lineWidth = 1.6
    c.beginPath()
    c.moveTo(0, -10)
    c.lineTo(7, 7)
    c.lineTo(0, 4)
    c.lineTo(-7, 7)
    c.closePath()
    c.fill()
    c.stroke()
    c.restore()
    drawArcOverlay(q, c, pt, w, h)
    const preview = q.preview && !q.picking && !q.pending && !q.whole && !q.compare
    show('mapTime', !!preview)
    show('mapHelp', !preview && !q.pointDrag && q.hoverAt == null)
    if (preview) {
      $('mapTime').style.left = position(q.preview.m.at)
      return paintPathTime(q, c, w, h)
    }
    if (q.picking || q.pending || q.whole || q.compare) return
    const active = q.pointDrag?.k.t ?? q.hoverAt
    const pin = q.mapPins.find((m) => m.at === active)
    if (pin) {
      c.strokeStyle = '#b1ffe9'
      c.lineWidth = 2
      c.beginPath()
      c.arc(pin.x, pin.y, 11, 0, pi * 2)
      c.stroke()
      const x = clamp(pin.x, 29, w - 29),
        y = pin.y < 37 ? pin.y + 26 : pin.y - 26
      c.fillStyle = '#10211fed'
      c.beginPath()
      c.roundRect(x - 26, y - 10, 52, 20, 5)
      c.fill()
      c.fillStyle = '#b1ffe9'
      c.fillText(stamp(pin.at), x, y)
    }
  }
  // The nearest visible handle wins, including when the camera covers a selected knot.
  function lensHit(q, e) {
    const b = lensMap.getBoundingClientRect()
    const distance = (m) => Math.hypot(e.clientX - b.left - m.x, e.clientY - b.top - m.y)
    let hit = null,
      limit = e.pointerType === 'touch' ? 17 : 12
    function consider(kind, items) {
      for (const m of items || []) {
        const d = distance(m)
        if (d < limit) {
          limit = d
          hit = { kind, m }
        }
      }
    }
    if (q.picking) consider('target', q.targets)
    else {
      if (!q.pending && !q.whole) {
        consider('point', q.mapPins)
        consider('ring', q.grips)
      }
      consider('lens', [q.mapLens])
      if (hit?.kind === 'point' && hit.m === q.covered) hit = { kind: 'lens', m: q.mapLens }
    }
    return (
      hit || pathHit(q, e.clientX - b.left, e.clientY - b.top, e.pointerType === 'touch' ? 12 : 7)
    )
  }
  function grabPoint(q, e, p) {
    const k = q.points.find((v) => v.t === p.at)
    if (!k) return
    e.preventDefault()
    stop()
    t = k.t
    q.zoomAt = 0
    const angle = heading(q.raw, t) + (q.raw.orbit ? orbit(q.raw, t) : 0)
    // Lock the projection and local axes at this knot's own time, not the previous playhead.
    q.pointDrag = {
      id: e.pointerId,
      k,
      x: k.x,
      z: k.z,
      px: e.clientX,
      py: e.clientY,
      scale: q.mapLens.scale,
      c: Math.cos(angle),
      s: Math.sin(angle),
    }
    lensMap.setPointerCapture(e.pointerId)
    lensMap.style.cursor = 'grabbing'
    ui()
  }
  function movePoint(q, e) {
    const g = q.pointDrag
    if (e.pointerId !== g.id) return
    const x = e.clientX - g.px,
      z = e.clientY - g.py
    if (!g.moved && Math.hypot(x, z) < 3) return
    g.moved = true
    g.k.x = g.x + (g.c * x - g.s * z) / g.scale
    g.k.z = g.z + (g.s * x + g.c * z) / g.scale
    dirty = true
  }
  function releasePoint(q, cancel = false) {
    const g = q?.pointDrag
    if (!g) return
    q.pointDrag = null
    lensMap.style.cursor = ''
    if (lensMap.hasPointerCapture(g.id)) lensMap.releasePointerCapture(g.id)
    if (g.insert) {
      if (cancel) return undoFrame()
    } else if (g.moved) {
      const { x, z } = g.k
      g.k.x = g.x
      g.k.z = g.z
      if (!cancel && (x !== g.x || z !== g.z)) {
        undoState()
        g.k.x = x
        g.k.z = z
      }
    }
    ui()
  }
  lensMap.onpointerdown = (e) => {
    const q = tuning
    if (!q?.mapLens || q.compare || !e.isPrimary || e.button !== 0) return
    const hit = lensHit(q, e)
    if (q.picking) return pickForShot(hit?.m.key)
    if (!hit) return
    q.hoverAt = null
    q.preview = null
    if (hit.kind === 'path') return insertOnPath(q, e, hit.m)
    if (hit.kind === 'point') return grabPoint(q, e, hit.m)
    if (hit.kind === 'ring') return beginArcDrag(q, e, hit.m)
    e.preventDefault()
    lensMap.setPointerCapture(e.pointerId)
    q.mapDrag = { x: e.clientX, y: e.clientY, scale: q.mapLens.scale, covered: q.covered?.at }
  }
  lensMap.onpointermove = (e) => {
    const q = tuning,
      g = q?.mapDrag
    if (q?.pointDrag) return movePoint(q, e)
    if (q?.arcDrag) return dragArc(q, e)
    if (!g || !lensMap.hasPointerCapture(e.pointerId)) {
      if (!q?.mapLens || q.picking || q.compare) {
        lensMap.style.cursor = ''
        return
      }
      const hit = lensHit(q, e)
      lensMap.style.cursor = hit?.kind === 'path' ? 'crosshair' : hit ? 'grab' : 'default'
      if (q.preview || hit?.kind === 'path') {
        q.preview = hit?.kind === 'path' ? hit : null
        dirty = true
      }
      const hover = hit?.kind === 'point' ? hit.m.at : null
      if (q.hoverAt !== hover) {
        q.hoverAt = hover
        dirty = true
      }
      return
    }
    const dx = (e.clientX - g.x) / g.scale,
      dz = (e.clientY - g.y) / g.scale
    if (!g.started) {
      if (Math.hypot(dx, dz) * g.scale < 3 || !startAdjustment()) return
      g.started = true
    }
    const a = heading(q.raw, t) + (q.raw.orbit ? orbit(q.raw, t) : 0),
      c = Math.cos(a),
      s = Math.sin(a)
    tweak({ x: c * dx - s * dz, z: s * dx + c * dz })
    g.x = e.clientX
    g.y = e.clientY
  }
  lensMap.onpointerleave = () => {
    if (tuning) {
      tuning.hoverAt = null
      tuning.preview = null
      dirty = true
    }
    if (!tuning?.pointDrag) lensMap.style.cursor = ''
  }
  lensMap.onpointerup = (e) => {
    const q = tuning
    if (q?.pointDrag?.id === e.pointerId) {
      movePoint(q, e)
      releasePoint(q)
    } else if (q?.mapDrag?.covered != null && !q.mapDrag.started) locateFrame(q.mapDrag.covered)
  }
  lensMap.onpointercancel = (e) => {
    if (tuning?.pointDrag?.id === e.pointerId) releasePoint(tuning, true)
  }
  lensMap.onlostpointercapture = (e) => {
    const q = tuning
    if (!q) return
    if (q.pointDrag?.id === e.pointerId) releasePoint(q, true)
    q.mapDrag = null
    if (q.arcDrag) {
      q.arcDrag = null
      ui()
    }
    dirty = true
  }
  window.addEventListener('blur', () => releasePoint(tuning, true))
  new ResizeObserver(() => (dirty = true)).observe(lensMap)

  // Optional five-second examples share an archived performance and leave the live set untouched.
  // Local tangent in units per second for the two cubic Bezier handles.
  // A shared velocity keeps the camera moving through the knot even with uneven timing.
  function cornerVelocity(points, i) {
    const a = points[i - 1],
      b = points[i],
      c = points[i + 1]
    if (!a || !c || !b.round) return vec()
    // A vertical adjustment must not change the ground track or its turn radius.
    const incoming = vec(b.x - a.x, 0, b.z - a.z),
      outgoing = vec(c.x - b.x, 0, c.z - b.z)
    const speed = Math.min(incoming.length() / (b.t - a.t), outgoing.length() / (c.t - b.t))
    const axis = incoming.normalize().add(outgoing.normalize())
    const amount = 2.25 * b.round * speed * Math.min(1, axis.length())
    const rate = axis.normalize().multiplyScalar(amount)
    // Keep the vertical tangent level at a crest or dip. A monotone climb may pass through.
    const up = (b.y - a.y) / (b.t - a.t),
      down = (c.y - b.y) / (c.t - b.t)
    if (up * down > 0) rate.y = (b.round * 2 * up * down) / (up + down)
    return rate
  }
  // The slider and the white map handle both edit the same tangent.
  // Never change the saved points just by scrubbing across a frame.
  function canRound(q, k = atPoint()) {
    if (shot.photo || running || q.compare || q.picking || q.whole) return false
    const at = k?.t ?? t
    if (at <= shot.a + 0.0049 || at >= shot.b - 0.0049) return false
    const pts = q.points
    return !!(
      q.moving ||
      (q.canInsert && q.raw.follow) ||
      pts[0]?.onPath ||
      (pts.length > 1 && pts[0].t < at && pts.at(-1).t > at)
    )
  }
  function syncRoundUI(q, k) {
    const active = canRound(q, k),
      point = q.pending || k
    show('cornerTools', !shot.photo)
    const bar = $('corner')
    bar.disabled = $('cornerZero').disabled = $('cornerMax').disabled = !active
    bar.value = active ? Math.round(100 * (point ? (point.round ?? 0) : 1)) : 0
    const value = active ? bar.value + '%' : '—'
    txt('roundValue', value)
    bar.setAttribute('aria-valuetext', value)
    $('cornerTools').title = active
      ? point
        ? '三次贝塞尔曲线 · 只调整当前构图点'
        : '拖动试调这一帧，确认后添加构图点'
      : running
        ? '暂停后调整圆角'
        : '选择路径中间的构图点或时间'
    txt(
      'mapHelp',
      q.picking
        ? '点选目标'
        : q.pending || q.whole
          ? '拖动机位'
          : q.covered
            ? '拖黄箭头新增构图'
            : q.canInsert
              ? '点黄线加点' + (q.grips?.length ? ' · 白环调圆度' : '')
              : '拖动机位',
    )
  }
  function setRound(value) {
    const q = tuning,
      k = atPoint()
    if (!canRound(q, k)) return
    if (!q.pending && !k) {
      q.beforePending = Math.max(0, q.stack.length - 1)
      q.pendingPath = copy(q.points)
      q.pending = splitPoint({ ...q, points: q.pendingPath }, t, true)
      updateControls()
    }
    const point = q.pending || k
    point.round = clamp(value, 0, 1)
    dirty = true
    $('undoTune').disabled = false
    syncRoundUI(q, k)
  }
  function adjustRound(value) {
    if (!canRound(tuning)) return
    if (!tuning.slidingRound) {
      undoState()
      tuning.slidingRound = true
    }
    setRound(value)
  }
  function endRound() {
    if (tuning) tuning.slidingRound = false
  }
  $('cornerZero').onclick = () => {
    adjustRound(0)
    endRound()
  }
  $('cornerMax').onclick = () => {
    adjustRound(1)
    endRound()
  }
  $('corner').oninput = (e) => adjustRound(e.target.valueAsNumber / 100)
  $('corner').onchange = $('corner').onblur = $('corner').onpointercancel = endRound
  function drawArcOverlay(q, c, pt, w, h) {
    q.grips = []
    q.targets = []
    if (q.compare) return
    for (const key of [...cast().map((a) => a.id), ...activeProps()]) {
      const p = target(key, t)
      if (!p) continue
      const m = { ...pt(p), key }
      q.targets.push(m)
      if (q.picking) {
        dot(c, m, '#aafade', 9, subjectName(key).slice(0, 1))
        c.strokeStyle = '#ecfff9'
        c.lineWidth = 1.4
        c.beginPath()
        c.arc(m.x, m.y, 11, 0, pi * 2)
        c.stroke()
      }
    }
    if (q.picking || q.pending || q.whole || running) return
    const pins = q.mapPins
    for (let i = 1; i < pins.length - 1; i++) {
      const p = pins[i],
        a = pins[i - 1],
        b = pins[i + 1]
      const unit = (x, y) => {
        const n = Math.hypot(x, y) || 1
        return { x: x / n, y: y / n }
      }
      const l = unit(a.x - p.x, a.y - p.y),
        r = unit(b.x - p.x, b.y - p.y)
      const len = Math.min(Math.hypot(a.x - p.x, a.y - p.y), Math.hypot(b.x - p.x, b.y - p.y))
      if (len < 10) continue
      let axis = unit(l.x + r.x, l.y + r.y)
      if (Math.hypot(l.x + r.x, l.y + r.y) < 0.3) axis = { x: l.y, y: -l.x }
      const span = clamp(len * 0.49, 16, 62),
        offset = 16 + (q.points[i].round || 0) * span
      if (
        p.x + axis.x * offset < 8 ||
        p.x + axis.x * offset > w - 8 ||
        p.y + axis.y * offset < 8 ||
        p.y + axis.y * offset > h - 8
      )
        axis = { x: -axis.x, y: -axis.y }
      const grip = { x: p.x + axis.x * offset, y: p.y + axis.y * offset, i, axis, span }
      q.grips.push(grip)
      const selected = closeTime(p.at, t)
      line(c, [p, grip], '#ffffffe3', 1.2, [2, 3])
      dot(c, grip, '#fff', selected ? 6.5 : 5.5)
      dot(c, grip, selected ? '#207761' : '#3f5054', 2.8)
    }
  }
  function beginArcDrag(q, e, grip) {
    e.preventDefault()
    stop()
    const k = q.points[grip.i]
    t = k.t
    lensMap.setPointerCapture(e.pointerId)
    q.arcDrag = { x: e.clientX, y: e.clientY, scale: q.mapLens.scale, grip, value: k.round || 0 }
    ui()
  }
  function dragArc(q, e) {
    const d = q.arcDrag,
      { axis, span } = d.grip
    const amount = (e.clientX - d.x) * axis.x + (e.clientY - d.y) * axis.y
    if (!d.started) {
      if (Math.abs(amount) < 1) return
      d.started = true
      undoState()
    }
    setRound(Math.round(100 * (d.value + amount / span)) / 100)
  }
  function toggleMap() {
    const panel = $('tunePanel'),
      big = panel.classList.toggle('mapLarge')
    $('largeMap').title = big ? '还原小地图' : '放大小地图'
    $('largeMap').setAttribute('aria-label', $('largeMap').title)
    $('largeMap').replaceChildren(icon(big ? 'Minimize2' : 'Maximize2'))
    dirty = true
  }
  $('largeMap').onclick = toggleMap

  // These bindings belong to a private material snapshot, never to a camera on set.
  function syncTargetUI(q) {
    const selecting = q.picking
    show('tuneTargets', !shot.photo)
    document.body.classList.toggle('lensPicking', !!selecting)
    show('pickLabel', !!selecting)
    if (selecting)
      txt(
        'pickLabel',
        '在画面或地图点选' + (selecting === 'look' ? '看向' : '跟随') + '目标 · Esc 取消',
      )
    else show('targetCursor', false)
    for (const name of ['Follow', 'Look']) {
      const key = name.toLowerCase(),
        targetId = q.raw[key],
        active = selecting === key
      const b = $('lensPick' + name)
      const noun = key === 'look' ? '看向' : '跟随'
      label(
        'lensPick' + name,
        key === 'look' ? 'ScanEye' : 'Crosshair',
        active ? '取消选取' : noun + (targetId ? ' ' + subjectName(targetId) : ''),
      )
      b.title = active
        ? '取消选取'
        : '整条素材 · ' + noun + (targetId ? ' ' + subjectName(targetId) : '')
      b.classList.toggle('bound', !!targetId)
      b.setAttribute('aria-pressed', !!active)
      show('lensClear' + name, !!targetId && !active)
      b.disabled = $('lensClear' + name).disabled = !!q.pending
    }
    if (selecting) for (const k of ['play', 'back', 'keepTune']) $(k).disabled = true
    $('tuneMore').inert = $('lensHeight').disabled = $('focal').disabled = !!selecting
    $('tuneTrack').inert = !!selecting
    $('seeRaw').disabled = !!selecting
    if (selecting) $('undoTune').disabled = true
  }
  function beginShotPick(which) {
    const q = tuning
    if (!q || q.pending) return
    stop()
    q.picking = q.picking === which ? '' : which
    if (q.picking) scout = { ...tunePose() }
    ui()
  }
  function pickForShot(key) {
    const q = tuning
    if (!q?.picking) return
    if (!key) return note('请点选人物、物品或场景位置')
    bindShot(q.picking, key)
  }
  function bindShot(which, key) {
    const q = tuning
    if (!q || q.pending) return
    q.picking = ''
    stop()
    if (q.raw[which] === key) return ui()
    undoState()
    const before = tunePose()
    const fieldsToCopy = [
      'keys',
      'mode',
      'soft',
      'follow',
      'look',
      'local',
      'hide',
      'rig',
      'orbit',
      'turns',
      'fit',
      'raw',
      'a',
      'b',
    ]
    const base = copy(Object.fromEntries(fieldsToCopy.map((k) => [k, q.raw[k]])))
    const rotation = heading(base, t) + (base.orbit ? orbit(base, t) : 0)
    bindTarget(base, which, key, true)
    if (which === 'follow' && rotation) {
      for (const p of [
        q.all,
        ...q.points,
        ...q.points.flatMap((v) => [v.rate, v.baseRate]).filter(Boolean),
      ]) {
        const v = vec(p.x, p.y, p.z).applyAxisAngle(vec(0, 1, 0), rotation)
        p.x = v.x
        p.z = v.z
      }
    }
    // Changing anchors keeps the currently composed position. Look-at aims through the subject.
    if (which === 'look' && key) {
      // A newly picked target starts centred. Following a different object keeps the framing.
      for (const p of [q.all, ...q.points]) {
        p.ax = p.ay = 0
        if (p.rate) p.rate.ax = p.rate.ay = 0
      }
    }
    const offset = motionAt(q.points, t),
      goal = relative(base, before, t, which === 'look' && !!key)
    const here = baseAt(base, t)
    for (const f of ['x', 'y', 'z', 'yaw', 'pitch']) q.all[f] = goal[f] - here[f] - offset[f]
    q.binding = base
    loadBaseline()
    ui()
    note(
      key
        ? (which === 'follow' ? '跟随 ' : '看向 ') + subjectName(key) + ' · 仅这条素材'
        : which === 'follow'
          ? '已解除跟随'
          : '已解除看向',
    )
  }
  for (const k of ['Follow', 'Look']) {
    $('lensPick' + k).onclick = () => beginShotPick(k.toLowerCase())
    $('lensClear' + k).onclick = () => bindShot(k.toLowerCase(), '')
  }

  // This overlay is a sibling of the render canvas. Thumbnails, photos and
  // video streams capture just the render canvas, never the guides.
  const frameLayers = new WeakMap()
  let activeAnchor = null
  function syncFrameAnchor(canvas, s, v, editable) {
    const layer = frameLayers.get(canvas)
    if (!layer) return
    const hidden = !(editable && s?.look && v && target(s.look, t))
    if (layer.hidden !== hidden) layer.hidden = hidden
    if (hidden) return
    const x = 0.5 + v.ax,
      y = 0.5 + v.ay
    layer.style.setProperty('--fx', 100 * x + '%')
    layer.style.setProperty('--fy', 100 * y + '%')
    layer.querySelector('output').textContent =
      Math.round(100 * x) + '% · ' + Math.round(100 * y) + '%'
  }
  function snapFrame(n, size) {
    for (const guide of [1 / 3, 0.5, 2 / 3]) {
      if (Math.abs(guide - n) * size < Math.min(7, size * 0.04)) return guide
    }
    return clamp(n, Math.max(0.03, 13 / size), Math.min(0.97, 1 - 13 / size))
  }
  function installFrameAnchor(canvas, uid) {
    const layer = document.createElement('div')
    layer.className = 'frameLayer'
    layer.hidden = true
    layer.innerHTML =
      '<div class="frameGuides"></div><button type="button" class="frameHandle" aria-label="构图锚点" title="拖动调整构图，双击回到中心"><svg viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="16" r="10"/><path d="M16 2v9m0 10v9M2 16h9m10 0h9"/></svg></button><output></output>'
    canvas.parentElement.append(layer)
    frameLayers.set(canvas, layer)
    const handle = layer.querySelector('button')
    const rig = () => (uid ? data.rigs.find((r) => r.id === uid) : null)
    const read = () => (uid ? baseAt(rig().cam, t) : viewPose())
    function begin() {
      if (uid) {
        if (!rig()) return false
        if (focused !== uid) focusRig(uid)
        beginTrim(rig())
      } else if (tuning) {
        if (!startAdjustment()) return false
      } else {
        if (focused) focusRig(null)
        fly = null
        droneQueue = []
        beginChange()
      }
      return true
    }
    function set(x, y) {
      const p = read(),
        ax = x - (p.ax ?? 0),
        ay = y - (p.ay ?? 0)
      if (uid) {
        const r = rig()
        for (const k of [...r.cam.keys, ...(r.cam.raw || [])]) {
          k.ax = (k.ax ?? 0) + ax
          k.ay = (k.ay ?? 0) + ay
        }
        cards.get(uid).frameTime = null
        dirty = true
      } else if (tuning) {
        tweak({ ax, ay })
      } else {
        const base = record?.base || proposal || baseAt(source(), t)
        if (record) {
          // Live framing stays independent of the preplanned camera path.
          record.framing = { ax: x, ay: y }
          Object.assign(record.base, record.framing)
          dirty = true
        } else modify({ ...base, ax: x, ay: y })
      }
    }
    function finish() {
      if (uid) {
        save()
        dirty = true
      } else if (!tuning && !record) changed()
    }
    function center() {
      const p = read()
      if (!(p.ax || p.ay) || !begin()) return
      set(0, 0)
      finish()
    }
    handle.onpointerdown = (e) => {
      if (e.button !== 0 || !e.isPrimary || activeAnchor) return
      e.stopPropagation()
      e.preventDefault()
      const p = read(),
        rect = canvas.getBoundingClientRect()
      activeAnchor = {
        handle,
        id: e.pointerId,
        rect,
        x: e.clientX,
        y: e.clientY,
        ax: p.ax ?? 0,
        ay: p.ay ?? 0,
        cancel: () => end(true),
      }
      handle.setPointerCapture(e.pointerId)
    }
    handle.onpointermove = (e) => {
      const g = activeAnchor
      if (!g || g.handle !== handle || e.pointerId !== g.id) return
      const dx = e.clientX - g.x,
        dy = e.clientY - g.y
      if (!g.moved) {
        if (Math.hypot(dx, dy) < 3 || !begin()) return
        g.moved = true
        layer.classList.add('dragging')
      }
      const x = snapFrame(0.5 + g.ax + dx / g.rect.width, g.rect.width)
      const y = snapFrame(0.5 + g.ay + dy / g.rect.height, g.rect.height)
      set(x - 0.5, y - 0.5)
    }
    function end(cancel) {
      const g = activeAnchor
      if (g?.handle !== handle) return
      activeAnchor = null
      layer.classList.remove('dragging')
      if (handle.hasPointerCapture(g.id)) handle.releasePointerCapture(g.id)
      if (!g.moved) return
      if (cancel && tuning && !uid) return undoFrame()
      if (cancel) set(g.ax, g.ay)
      finish()
    }
    handle.onpointerup = (e) => {
      if (activeAnchor?.id !== e.pointerId) return
      handle.onpointermove(e)
      end(false)
    }
    handle.onlostpointercapture = handle.onpointercancel = () => end(true)
    handle.ondblclick = (e) => {
      e.preventDefault()
      e.stopPropagation()
      center()
    }
    handle.onkeydown = (e) => {
      if (!['Home', 'Enter', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key))
        return
      e.preventDefault()
      e.stopPropagation()
      if (e.key === 'Home' || e.key === 'Enter') return center()
      const p = read(),
        step = e.shiftKey ? 0.05 : 0.01
      if (!begin()) return
      set(
        clamp(p.ax + step * ((e.key === 'ArrowRight') - (e.key === 'ArrowLeft')), -0.47, 0.47),
        clamp(p.ay + step * ((e.key === 'ArrowDown') - (e.key === 'ArrowUp')), -0.47, 0.47),
      )
      finish()
    }
  }
  installFrameAnchor(C)
  window.addEventListener('blur', () => activeAnchor?.cancel())
  window.addEventListener(
    'keydown',
    (e) => {
      if (!activeAnchor) return
      e.stopImmediatePropagation()
      e.preventDefault()
      if (e.key === 'Escape') activeAnchor.cancel()
    },
    true,
  )

  $('returnEditor').onclick = () => {
    if (busy() || tuning) return note('请先结束当前操作，再返回编辑器')
    stop()
    save()
    host.close()
  }
  world = host.world
  makeBox()
  if (host.data) load(host.data)
  else newScene()
  const observer = new ResizeObserver(resize)
  observer.observe(C)
  resize()
  const stopFrames = runViewportFrames(
    loop,
    () => {
      last = 0
      dirty = true
    },
    window,
  )
  return () => {
    stopFrames()
    releaseFrames?.()
    observer.disconnect()
    clearTargetHover()
    keys.clear()
    if (job) endMovie(true)
  }
}

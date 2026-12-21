'use client'
import { swallowNextClick } from '@pascal-app/editor'
import { createSceneSurfaceQuery } from '@pascal-app/editor/surfaces'
import { pickViewFocus } from '@pascal-app/viewer'
import { Html } from '@react-three/drei'
import { useThree } from '@react-three/fiber'
import { useCallback, useLayoutEffect, useRef } from 'react'
import { type Group, Raycaster, Vector2, Vector3 } from 'three'
import { useScene, type AnyNodeId } from '@pascal-app/core'
import { useI18n } from '@pascal-app/editor/i18n'
import { nodeName } from './installed-lights'
import { StrandScope, StrandTabs, useStrandTab } from './strand-tabs'
import { VerticalSlider } from './vertical-slider'
import { useSupportSelection } from './support-selection'
import { useText } from './controls'
import {
  ALL_LINES,
  placedRows,
  isReviewing,
  type InstallRow,
  reviewedRow,
  updateScope,
} from './install-plan'
import { chip } from './layer-actions'
import { useLayerView } from './light-layers'
import { dragLine } from './line-drag'
import { formAllowed } from './line-form'
import { LineGrips } from './line-grips'
import { GuideStroke } from './mount-feedback'
import { worldCable } from './mount-picker'
import { BatchControls } from './multi-light-panel'
import { makeLayout } from './layout'
import { lampMatrix } from './lamp-envelope'
import { layoutBounds } from './bulb-shape'
import {
  bindPath,
  canReshape,
  checkpoint,
  editLine,
  editAllLines,
  selectLine,
  lineMatrix,
  manualPath,
  restoreEdit,
  splitLine,
  liftLine,
  lineHeight,
  visibleSupports,
  type LineKey,
  type Patch,
} from './placed-edit'
import { ProductGrid, LightColors } from './products'
import { InstallParameters } from './quick-panel'
import { useLightDraft } from './store'
import { type LightSettings, StringLightNode } from './schema'
import { removeSupport } from './support-operations'
import { LightSlider } from './light-slider'

function report(fn: () => void) {
  try {
    fn()
  } catch (e) {
    useLightDraft.setState({ error: e instanceof Error ? e.message : String(e) })
  }
}
const cables = new WeakMap<InstallRow, ReturnType<typeof worldCable>>()
function runs(row: InstallRow) {
  const old = cables.get(row)
  if (old) return old
  const matrix = lineMatrix(row)
  if (!row.settings || !matrix) return []
  const lines = worldCable(row.settings, matrix)
  cables.set(row, lines)
  return lines
}
// Only build the lamp hit segments on demand, never during slider previews.
const hits = new WeakMap<InstallRow, ReturnType<typeof worldCable>>()
function hitRuns(row: InstallRow) {
  const cached = hits.get(row)
  if (cached) return cached
  const n = row.settings,
    matrix = lineMatrix(row)
  if (!n || !matrix) return []
  const lines = [...runs(row)]
  const tip = layoutBounds(n).max.y
  for (const lamp of makeLayout(n).bulbs) {
    const end = new Vector3(0, tip, 0).applyMatrix4(lampMatrix(n, lamp, 0)).applyMatrix4(matrix)
    lines.push([
      new Vector3(...lamp.mount).applyMatrix4(matrix).toArray(),
      new Vector3(...lamp.position).applyMatrix4(matrix).toArray(),
      end.toArray(),
    ])
  }
  hits.set(row, lines)
  return lines
}
function guides(row: InstallRow) {
  const cable = runs(row)
  return cable.length ? cable : hitRuns(row)
}
function setHover(hoverLine: LineKey) {
  if (useLayerView.getState().hoverLine !== hoverLine) useLayerView.setState({ hoverLine })
}
export function PlacedHitTest() {
  const { camera, gl, controls, invalidate } = useThree(),
    t = useText()
  const key = useLayerView((s) => s.review)
  const cfg = useLightDraft((d) => d.install)
  const hover = useLayerView((s) => s.hoverLine)
  const row = reviewedRow(cfg, key),
    hovered = reviewedRow(cfg, hover)
  const marker = useRef<Group>(null)
  const pointer = useRef<Vector3 | null>(null)
  const cancel = useRef<(() => void) | undefined>(undefined)
  const begin = useCallback(
    (e: PointerEvent, k: LineKey, r: InstallRow, p: Vector3, i: number | null) => {
      if (!canReshape(r.settings!)) return
      const before = checkpoint(k)
      cancel.current = dragLine(
        e,
        camera,
        gl.domElement,
        r,
        p,
        i,
        (patch) => editLine(k, patch, before),
        (ok, moved) => {
          cancel.current = undefined
          if (!ok && moved && useLightDraft.getState().install) restoreEdit(before)
        },
      )
    },
    [camera, gl],
  )
  useLayoutEffect(() => {
    const canvas = gl.domElement,
      ray = new Raycaster()
    let last: { time: number; x: number; y: number; key: LineKey } | undefined
    const pick = (e: PointerEvent) => {
      const d = useLightDraft.getState(),
        cfg = d.install
      if (!cfg || d.confirmExit || d.showOriginal || d.brush || cancel.current) return
      const rect = canvas.getBoundingClientRect()
      const mouse = new Vector2(
        (2 * (e.clientX - rect.left)) / rect.width - 1,
        1 - (2 * (e.clientY - rect.top)) / rect.height,
      )
      ray.setFromCamera(mouse, camera)
      let best = 11,
        depth = Infinity,
        found: { r: InstallRow; k: LineKey; p: Vector3 } | undefined
      function test(r: InstallRow, k: LineKey) {
        const p = pickViewFocus(camera, ray.ray, mouse, rect, hitRuns(r), best)
        if (!p) return
        const s = p.clone().project(camera)
        const distance = Math.hypot((s.x - mouse.x) * rect.width, (s.y - mouse.y) * rect.height) / 2
        if (distance >= best - 0.1 && s.z >= depth) return
        best = distance
        depth = s.z
        found = { r, k, p }
      }
      for (const r of Object.values(cfg.existing ?? {})) test(r, r.key)
      cfg.lines?.forEach(test)
      return found
    }
    const down = (e: PointerEvent) => {
      if (
        e.target !== canvas ||
        e.button !== 0 ||
        e.metaKey ||
        e.ctrlKey ||
        cancel.current ||
        (controls as { mouseButtons?: { left?: number } } | null)?.mouseButtons?.left
      )
        return
      const d = useLightDraft.getState()
      if (!d.install || d.confirmExit || d.showOriginal || d.brush) return
      cancelAnimationFrame(frame)
      const hit = pick(e)
      pointer.current = null
      setHover(-1)
      if (!hit) {
        last = undefined
        if (!isReviewing(d.install, useLayerView.getState().review)) return
        selectLine(-1)
        // The same press must reach the placement tool on an unused surface.
        if (
          (d.install.manual || (d.install.parts && !d.install.part)) &&
          createSceneSurfaceQuery({ targetIds: d.install.selected })(ray.ray)
        )
          return
        e.preventDefault()
        e.stopImmediatePropagation()
        swallowNextClick(canvas)
        return
      }
      e.preventDefault()
      e.stopImmediatePropagation()
      swallowNextClick(canvas)
      const { r, k, p } = hit
      selectLine(k)
      if (
        last &&
        last.key === k &&
        e.timeStamp - last.time < 360 &&
        Math.hypot(last.x - e.clientX, last.y - e.clientY) < 5 &&
        canReshape(r.settings!)
      ) {
        last = undefined
        const m = lineMatrix(r)!
        report(() =>
          editLine(k, bindPath(r, splitLine(r.settings!, p.applyMatrix4(m.clone().invert())), m)),
        )
        return
      }
      last = { key: k, time: e.timeStamp, x: e.clientX, y: e.clientY }
      begin(e, k, r, p, null)
    }
    let frame = 0
    const move = (e: PointerEvent) => {
      cancelAnimationFrame(frame)
      if (e.buttons || cancel.current) return leave()
      frame = requestAnimationFrame(() => {
        const hit = pick(e)
        pointer.current = hit?.p ?? null
        if (hit && marker.current) {
          marker.current.position.copy(hit.p)
          invalidate()
        }
        setHover(hit?.k ?? -1)
      })
    }
    const leave = () => {
      pointer.current = null
      cancelAnimationFrame(frame)
      setHover(-1)
    }
    window.addEventListener('pointerdown', down, true)
    canvas.addEventListener('pointermove', move, true)
    canvas.addEventListener('pointerleave', leave)
    return () => {
      leave()
      cancel.current?.()
      window.removeEventListener('pointerdown', down, true)
      canvas.removeEventListener('pointermove', move, true)
      canvas.removeEventListener('pointerleave', leave)
    }
  }, [camera, gl, controls, begin, invalidate])
  const showPath = useStrandTab() === 'install'
  const entries = cfg ? placedRows(cfg) : []
  const lines = row ? (showPath ? guides(row) : runs(row)) : [],
    over = hovered ? guides(hovered) : [],
    batch =
      key === ALL_LINES
        ? entries.flatMap((entry) => (showPath ? guides(entry.row) : runs(entry.row)))
        : []
  const index = entries.findIndex((entry) => entry.key === hover)
  const n = row?.settings,
    m = row && lineMatrix(row)
  return (
    <>
      {batch[0]?.[0] && <GuideStroke state="batch" lines={batch} point={batch[0][0]} />}
      {over[0]?.[0] && <GuideStroke state="hover" lines={over} point={over[0][0]} />}
      {hovered && pointer.current && (
        <group ref={marker} position={pointer.current}>
          <Html zIndexRange={[36, 34]} style={{ pointerEvents: 'none' }}>
            <div
              data-light-hover=""
              className="whitespace-nowrap rounded-md bg-amber-300 px-2 py-1 text-xs font-medium text-zinc-950 shadow-md"
              style={{ transform: 'translate(14px,-140%)' }}
            >
              {t('第 ' + (index + 1) + ' 条', 'Line ' + (index + 1))} ·{' '}
              {hovered === row ? t('已选中', 'Selected') : t('点击编辑', 'Click to edit')}
            </div>
          </Html>
        </group>
      )}
      {lines[0]?.[0] && <GuideStroke outline lines={lines} point={lines[0][0]} />}
      {row && n && m && canReshape(n) && (
        <>
          {visibleSupports(n).map((p, i) => {
            const pos = new Vector3(...p).applyMatrix4(m)
            const label =
              !n.closed && i === 0
                ? t('起点', 'Start')
                : !n.closed && i === n.points.length - 1
                  ? t('终点', 'End')
                  : String(i + 1)
            return (
              <Html key={label} center position={pos} zIndexRange={[38, 37]}>
                <button
                  type="button"
                  data-placed-support={i}
                  aria-label={label}
                  title={t(
                    '拖动调整，Shift 仅调高度，Alt 自由移动，双击删除挂点',
                    'Drag to move, Shift for height, Alt for free movement, double-click to remove',
                  )}
                  className={
                    'h-6 cursor-grab touch-none whitespace-nowrap rounded-full border-2 border-white px-1.5 text-xs text-white shadow-md active:cursor-grabbing ' +
                    (i ? 'bg-violet-600' : 'bg-emerald-700')
                  }
                  onPointerDown={(e) => {
                    if (e.button !== 0 || cancel.current) return
                    e.stopPropagation()
                    e.preventDefault()
                    useSupportSelection.getState().select(row.key, i)
                    begin(e.nativeEvent, key, row, pos, i)
                  }}
                  onDoubleClick={(e) => {
                    e.stopPropagation()
                    if (n.points.length <= (n.closed ? 3 : 2)) return
                    const patch = removeSupport(n, i)
                    editLine(key, { ...patch, ...manualPath(n, patch.points, patch.anchors) })
                  }}
                >
                  {label}
                </button>
              </Html>
            )
          })}
          {n.points.length === 2 && !n.closed && n.lineForm && formAllowed(n) && (
            <LineGrips value={n} matrix={m} editKey={key} />
          )}
        </>
      )}
    </>
  )
}
export function PlacedLights() {
  const cfg = useLightDraft((s) => s.install),
    i = useLayerView((s) => s.review),
    hover = useLayerView((s) => s.hoverLine),
    t = useText()
  const tab = useStrandTab()
  const { label } = useI18n()
  const host = useScene((s) =>
    cfg?.selected[0] ? s.nodes[cfg.selected[0] as AnyNodeId] : undefined,
  )
  const support = useSupportSelection()
  const initial = useRef<ReturnType<typeof checkpoint> | null>(null)
  useLayoutEffect(() => {
    if (initial.current?.review !== i) initial.current = null
  }, [i])
  if (!cfg) return null
  const lines = cfg.lines ?? [],
    row = reviewedRow(cfg, i),
    n = row?.settings
  const entries = placedRows(cfg)

  const all = i === ALL_LINES && entries.length > 1
  const batch = (derive: (n: LightSettings) => Patch | undefined, live = false) => {
    const before = initial.current ?? checkpoint(ALL_LINES)
    initial.current = live ? before : null
    report(() => editAllLines(derive, before))
  }
  const preview = (p: Patch) => {
    if (initial.current?.review !== i) initial.current = checkpoint(i)
    editLine(i, p, initial.current)
  }
  const apply = (p: Patch) => {
    const start = initial.current
    initial.current = null
    report(() => editLine(i, p, start?.review === i ? start : undefined))
  }
  const index =
    row && support.nodeId === row.key ? Math.min(support.index, n!.points.length - 1) : 0
  return (
    <section className="space-y-3 text-xs" data-placed-lights="">
      <StrandScope
        name={
          cfg.selected.length > 1
            ? t('所选物品', 'Selected objects')
            : host
              ? nodeName(host, label)
              : t('物品灯串', 'Object lights')
        }
        total={entries.length}
        count={all ? entries.length : n ? 1 : 0}
        number={entries.findIndex((e) => e.key === i) + 1}
        mode={all ? 'all' : n ? 'single' : 'new'}
        create={() => selectLine(-1)}
        single={() =>
          selectLine(
            n
              ? i
              : (entries.find((e) => e.key === useLayerView.getState().lastStrand)?.key ??
                  entries[0]!.key),
          )
        }
        all={() => selectLine(ALL_LINES)}
      >
        {entries.map(({ row: l, key }, j) => (
          <button
            key={l.key}
            aria-label={t('第 ' + (j + 1) + ' 条', 'Line ' + (j + 1))}
            type="button"
            className={chip}
            style={hover === key ? { outline: '2px solid #ffb02e' } : undefined}
            title={
              typeof key === 'string' ? t('已安装', 'Installed') : t('本次已放置', 'Placed now')
            }
            aria-pressed={all || i === key}
            onPointerEnter={() => setHover(key)}
            onPointerLeave={() => setHover(-1)}
            onClick={() => selectLine(key)}
          >
            <span
              className="size-2.5 shrink-0 rounded-full"
              style={{
                background:
                  l.settings && l.settings.colorRule !== 'uniform' && l.settings.colors.length > 1
                    ? 'conic-gradient(' + l.settings.colors.join(',') + ')'
                    : l.settings?.colors[0],
              }}
            />
            {j + 1}
          </button>
        ))}
      </StrandScope>
      <StrandTabs />
      {all && (
        <div className="space-y-3" data-light-batch="">
          <BatchControls
            levelId={entries[0]?.row.levelId}
            rows={entries.flatMap(({ row }) => (row.settings ? [row.settings] : []))}
            apply={(_, patch) => batch(() => patch)}
            preview={(_, patch) => batch(() => patch, true)}
            daylight={(followSun) => batch(() => ({ followSun }))}
            layout={(accept, patch, live) => batch((n) => (accept(n) ? patch(n) : undefined), live)}
          />
        </div>
      )}
      {row && n && (
        <div key={i} className="space-y-3">
          {tab === 'product' && <ProductGrid value={n} placed change={apply} />}
          <InstallParameters tab={tab} value={n} apply={apply} preview={preview} />
          {tab === 'install' && !canReshape(n) && (
            <p className="text-muted-foreground">
              {t('此装法的位置由安装区域决定。', 'Placement follows its mounting area.')}
            </p>
          )}
          {tab === 'install' && canReshape(n) && (
            <>
              <VerticalSlider
                height={lineHeight(n)}
                move={(dy, live) => {
                  const start = initial.current
                  const value =
                    (typeof i === 'string' ? start?.existing?.[i] : start?.lines?.[i])?.settings ??
                    n
                  report(() => (live ? preview : apply)(liftLine(value, dy, row.levelId)))
                }}
              />
              <div className="flex max-h-24 flex-wrap gap-1 overflow-y-auto">
                {Array.from(n.points.keys(), (j) => (
                  <button
                    type="button"
                    key={j}
                    className={chip}
                    aria-pressed={index === j}
                    onClick={() => support.select(row.key, j)}
                  >
                    {!n.closed && j === 0
                      ? t('起点', 'Start')
                      : !n.closed && j === n.points.length - 1
                        ? t('终点', 'End')
                        : t('挂点 ', 'Point ') + (j + 1)}
                  </button>
                ))}
              </div>
              {visibleSupports(n)[index]!.map((v, axis) => {
                const move = (cm: number) => {
                  const points = visibleSupports(n).map((p, j) =>
                    j === index
                      ? (p.map((c, k) =>
                          k === axis ? cm / 100 : c,
                        ) as LightSettings['points'][number])
                      : p,
                  )
                  return bindPath(row, manualPath(n, points), lineMatrix(row)!)
                }
                return (
                  <LightSlider
                    key={index + '-' + ['X', 'Y', 'Z'][axis]}
                    label={t('挂点 ', 'Point ') + ['X', 'Y', 'Z'][axis]}
                    value={v * 100}
                    min={Math.min(-200, Math.floor(v * 100))}
                    max={Math.max(400, Math.ceil(v * 100))}
                    unit="cm"
                    step={0.1}
                    precision={1}
                    onChange={(cm) => preview(move(cm))}
                    onCommit={(cm) => apply(move(cm))}
                  />
                )
              })}
              <div className="flex gap-1">
                {!n.closed && (
                  <button
                    type="button"
                    className={chip + ' flex-1'}
                    onClick={() => {
                      const points = visibleSupports(n),
                        end = points.length - 1
                      if (
                        new Vector3(...points[0]!).distanceTo(new Vector3(...points[end]!)) < 0.005
                      )
                        return
                      const anchors = n.anchors
                        .filter((a) => a.index === 0 || a.index === end)
                        .map((a) => ({ ...a, index: a.index ? 1 : 0 }))
                      apply(
                        bindPath(
                          row,
                          {
                            ...manualPath(n, [points[0]!, points[end]!], anchors),
                            lineForm: undefined,
                            curve: 'straight',
                            spanSag: [],
                            spanKinds: [],
                            tangents: [],
                            skippedSpans: undefined,
                          },
                          lineMatrix(row)!,
                        ),
                      )
                    }}
                  >
                    {t('首尾拉直', 'Straighten ends')}
                  </button>
                )}
                <button
                  type="button"
                  className={chip + ' flex-1'}
                  disabled={!row.original}
                  onClick={() => {
                    const r = row.original!
                    apply({
                      points: r.points,
                      anchors: r.anchors,
                      curve: r.curve,
                      lineForm: r.lineForm,
                      lineStations: r.lineStations,
                      spanKinds: r.spanKinds,
                      spanSag: r.spanSag,
                      tangents: r.tangents,
                      quickMount: r.quickMount,
                      frameSeat: r.frameSeat,
                      frameRange: r.frameRange,
                      railSeat: r.railSeat,
                      boundary: r.boundary,
                      modelPart: r.modelPart,
                      skippedSpans: r.skippedSpans,
                    })
                  }}
                >
                  {typeof i === 'string'
                    ? t('恢复原路径', 'Restore path')
                    : t('恢复初始路径', 'Restore initial path')}
                </button>
              </div>
              <p className="text-muted-foreground">
                {t(
                  '拖线移动整串，双击线身加点，双击挂点删除。',
                  'Drag to move. Double-click the wire to add a point or a support to remove it.',
                )}
              </p>
            </>
          )}
          {tab === 'light' && <LightColors value={n} change={apply} preview={preview} />}
          <div className="flex gap-1">
            {canReshape(n) && (
              <button
                type="button"
                className={chip + ' flex-1'}
                onClick={() => {
                  const settings = { ...n, ...liftLine(n, 0.15, row.levelId) }
                  updateScope({
                    lines: [
                      ...lines,
                      {
                        id: row.id,
                        levelId: row.levelId,
                        key: StringLightNode.shape.id.parse(undefined),
                        label: row.label,
                        settings,
                      },
                    ],
                    undoEdit: checkpoint(i),
                  })
                  selectLine(lines.length)
                }}
              >
                {t('复制此条', 'Duplicate')}
              </button>
            )}
            {typeof i === 'number' && (
              <button
                type="button"
                className={chip + ' flex-1 text-destructive'}
                onClick={() => {
                  updateScope({ lines: lines.filter((_, j) => j !== i), undoEdit: checkpoint(i) })
                  selectLine(-1)
                }}
              >
                {t('移除此条', 'Remove line')}
              </button>
            )}
          </div>
        </div>
      )}
    </section>
  )
}

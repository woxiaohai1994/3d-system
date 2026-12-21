'use client'
import { ChoiceMenu, Choice } from '@pascal-app/editor/ui/dropdown-menu'
import { fenceInside } from './fence-guide'
import { layoutLevel } from './layout-level'
import { RailSection } from './rail-section'
import type { StrandTab } from './strand-tabs'
import { formAllowed } from './line-form'
import { LineFormControls } from './line-form-controls'
import { RimControls } from './rim-controls'
import { type AnyNodeId, type CameraPose, useScene } from '@pascal-app/core'
import { LightSlider } from './light-slider'
import { SliderControl, subscribeCameraPose, useEditor } from '@pascal-app/editor'
import { useViewer } from '@pascal-app/viewer'
import {
  ArrowDownToLine,
  Brush,
  Eraser,
  Heart,
  Link2,
  Minus,
  MousePointer2,
  Move3d,
  PenTool,
  RotateCcw,
  Scan,
  Shrub,
  SquareDashed,
  Tent,
  Undo2,
  UnfoldVertical,
  View,
  ZoomIn,
} from 'lucide-react'
import { useMemo, useState } from 'react'
import { Box3, Vector3 } from 'three'
import { type Boundary, stakeBoundary, wallTop } from './boundary-layout'
import { type Canopy, neededSupports } from './canopy'

import { useText } from './controls'
import { extendGuide, facingWallSupports, undoLightPoint } from './drafting'
import { beginLightDrawing } from './drawing-session'
import { dropFactor } from './drop-path'
import { EaveSelector } from './eave-selector'
import { type Cover, isFoliage, traceFoliage } from './foliage'
import { frameRange } from './frame-guide'
import { FramePicker, FramePosition } from './frame-picker'
import { readLightZones } from './light-zones'
import { ZoneButtons } from './zone-controls'
import { startSelection } from './host-install'
import { HeightStrip } from './height-strip'
import {
  applyLightView,
  clipInspectionPose,
  framePickedHost,
  switchInstallView,
  toggleInstallViews,
  useInstallViews,
} from './install-view'
import { InstallViews } from './install-views'
import { buildCable } from './layout'
import { linkedSag } from './light-path'
import { previewHeart } from './path-template'
import { pavilionSection } from './pavilion'
import {
  adjustFrameSeat,
  adjustRailSeat,
  columnPatch,
  findWallAdjustment,
  previewHost,
} from './quick-install'
import { frameLine, alreadyPlaced } from './install-plan'
import { mountKind } from './quick-layout'
import { LIGHT_KIND, type LightSettings } from './schema'
import { type QuickMode, setDraft, useLightDraft } from './store'

export const chip =
  'flex min-h-8 min-w-0 flex-1 items-center justify-center gap-1 rounded-lg border border-border/60 bg-secondary px-1.5 text-xs font-medium hover:bg-accent aria-pressed:border-violet-400 aria-pressed:bg-violet-400/15 aria-pressed:text-violet-500 dark:aria-pressed:text-violet-200 disabled:opacity-40'

function WallClearance({ value, issue }: { value: LightSettings; issue: string }) {
  const t = useText()
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<{
    current: LightSettings
    before?: LightSettings
    label: string
  }>()
  const search = async () => {
    setBusy(true)
    try {
      const choice = await findWallAdjustment()
      if (value !== useLightDraft.getState().settings) return
      if (!choice) {
        setResult({
          current: value,
          label: t('附近仍有遮挡，请调整高度或距离', 'Still blocked. Adjust height or offset.'),
        })
        return
      }
      const { settings, down } = choice
      const label = t('降低 ', 'Lowered ') + down + ' cm'
      setDraft(settings)
      setResult({ before: value, current: useLightDraft.getState().settings, label })
    } catch (e) {
      useLightDraft.setState({ error: e instanceof Error ? e.message : String(e) })
    } finally {
      setBusy(false)
    }
  }
  if (result?.current === value)
    return (
      <div role="status" className="flex items-center gap-1 text-xs">
        <span className="flex-1">{result.label}</span>
        {result.before && (
          <button
            type="button"
            className={chip + ' max-w-20'}
            onClick={() => {
              setDraft(result.before!)
              setResult(undefined)
            }}
          >
            <Undo2 size={14} />
            {t('还原', 'Revert')}
          </button>
        )}
      </div>
    )
  if (!issue) return null
  return (
    <button type="button" className={chip + ' w-full'} onClick={search} disabled={busy}>
      <Scan size={14} />
      {busy ? t('正在试放…', 'Checking…') : t('自动避让', 'Find clearance')}
    </button>
  )
}

function FlipFace({ flip }: { flip: () => void }) {
  const t = useText()
  return (
    <button type="button" className={chip + ' w-full'} onClick={flip}>
      <RotateCcw size={14} />
      {t('换到另一面', 'Flip side')}
    </button>
  )
}

function WallSelector({
  id,
  value,
  select,
}: {
  id: string
  value: LightSettings
  select: (change: Partial<Boundary>, host?: string) => void
}) {
  const t = useText()
  const nodes = useScene((s) => s.nodes)
  const config = value.boundary!
  const outline = useMemo(() => {
    const host = nodes[id as AnyNodeId]
    if (host?.type !== 'wall') return
    const path = wallTop(nodes, host, { ...config, range: 'loop' })
    if (!path.closed) return
    const spans: number[] = []
    const cable = buildCable({ ...value, ...path }, spans, nodes)
    const box = new Box3().setFromPoints(cable.map((p) => new Vector3(...p)))
    const center = box.getCenter(new Vector3()),
      size = box.getSize(new Vector3())
    const scale = Math.min(192 / Math.max(0.01, size.x), 72 / Math.max(0.01, size.z))
    const coords = cable.map(([x, , z]) =>
      [108 + (x - center.x) * scale, 48 + (z - center.z) * scale].join(','),
    )
    const edges = path.anchors.map((a) => ({
      id: a.nodeId,
      label: nodes[a.nodeId as AnyNodeId]?.name,
      points: [] as string[],
    }))
    spans.forEach((span, i) => {
      const edge = edges[span]!
      if (!edge.points.length) edge.points.push(coords[i]!)
      edge.points.push(coords[i + 1]!)
    })
    return edges
  }, [config, id, nodes, value])
  const edge = outline ? config.edge % outline.length : 0
  const [hover, setHover] = useState<number>()
  const label = (i: number) => outline?.[i]?.label || t('墙面 ', 'Wall ') + (i + 1)
  return (
    <>
      <FlipFace
        flip={() =>
          select(
            {
              ...(config.exterior === undefined
                ? { reverse: !config.reverse }
                : { exterior: !config.exterior }),
              edge: 0,
            },
            value.closed ? id : value.anchors[0]?.nodeId,
          )
        }
      />
      {outline && (
        <>
          <div className="flex gap-1">
            {(['loop', 'edge'] as const).map((range) => (
              <button
                key={range}
                type="button"
                className={chip}
                aria-pressed={config.range === range}
                onClick={() => select({ range })}
              >
                {range === 'edge' ? <Minus size={14} /> : <SquareDashed size={14} />}
                {range === 'edge' ? t('单边', 'Edge') : t('整圈', 'Loop')}
              </button>
            ))}
          </div>
          <div className="rounded-lg bg-secondary/60 p-1.5">
            <svg
              className="mx-auto block h-24 max-w-full"
              viewBox="0 0 216 96"
              aria-label={t('墙面平面图', 'Wall plan')}
            >
              <title>{t('选择一面墙', 'Pick a wall')}</title>
              {outline.map(({ points, id: wall }, i) => (
                <g
                  key={wall}
                  className={
                    i === hover
                      ? 'text-sky-500'
                      : config.range === 'loop' || edge === i
                        ? 'text-violet-500 dark:text-violet-300'
                        : 'text-muted-foreground/60'
                  }
                >
                  <polyline
                    points={points.join(' ')}
                    fill="none"
                    strokeWidth={4}
                    stroke="currentColor"
                    strokeLinecap="round"
                  />
                  {/* biome-ignore lint/a11y/useSemanticElements: SVG has no native button that follows a curved stroke. */}
                  <polyline
                    points={points.join(' ')}
                    fill="none"
                    strokeWidth={16}
                    stroke="transparent"
                    role="button"
                    aria-label={t('只选', 'Choose ') + label(i)}
                    aria-pressed={config.range === 'edge' && edge === i}
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        e.stopPropagation()
                        select({ edge: i, range: 'edge' })
                      }
                    }}
                    onFocus={() => setHover(i)}
                    onBlur={() => setHover(undefined)}
                    className="cursor-pointer focus-visible:outline-2 focus-visible:outline-sky-400"
                    onPointerEnter={() => setHover(i)}
                    onPointerLeave={() => setHover(undefined)}
                    onClick={() => select({ edge: i, range: 'edge' })}
                  >
                    <title>{label(i)}</title>
                  </polyline>
                </g>
              ))}
            </svg>
            <ChoiceMenu
              aria-label={t('选择墙面', 'Choose wall')}
              className="h-8 w-full min-w-0 truncate rounded-md border border-border/60 bg-background px-2 text-xs"
              value={config.range === 'loop' ? 'all' : edge}
              onPick={(picked) =>
                select(
                  picked === 'all' ? { range: 'loop' } : { edge: Number(picked), range: 'edge' },
                )
              }
            >
              <Choice value="all">
                {t('全部墙面', 'All walls')} · {outline.length}
              </Choice>
              {outline.map(({ id: wall }, i) => (
                <Choice key={wall} value={i}>
                  {i + 1} · {label(i)}
                </Choice>
              ))}
            </ChoiceMenu>
          </div>
        </>
      )}
    </>
  )
}

function ClipOptions({
  value,
  apply,
}: {
  value: LightSettings
  apply: (patch: Partial<LightSettings>) => void
}) {
  const t = useText()
  const [prior, remember] = useState<CameraPose>()
  const inspect = () => {
    if (prior) {
      applyLightView(prior)
      remember(undefined)
      return
    }
    const next = clipInspectionPose(value)
    if (!next) return
    const unsubscribe = subscribeCameraPose((pose) => remember(pose))
    unsubscribe()
    applyLightView(next)
  }
  return (
    <div className="flex gap-1">
      {!value.asset &&
        (value.quickMount === 'eave' || (!value.quickMount && value.clipMount)) &&
        (['edge', 'plate'] as const).map((kind) => (
          <button
            type="button"
            key={kind}
            className={chip + ' whitespace-nowrap !px-0.5'}
            aria-pressed={(value.clipMount ?? 'edge') === kind}
            onClick={() => apply({ clipMount: kind })}
          >
            <svg
              aria-hidden="true"
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeLinecap="round"
              strokeWidth="1.8"
            >
              <path d="M2 6H11V14H2" stroke="none" fill="currentColor" opacity=".28" />
              <path d={kind === 'edge' ? 'M6 3.5H14V16.5H6M14 15L18 18' : 'M13 4V16M13 10L18 17'} />
              <circle cx="19" cy="19" r="2.5" />
            </svg>
            {kind === 'edge' ? t('檐口夹装', 'Edge') : t('贴板安装', 'Plate')}
          </button>
        ))}
      <button
        type="button"
        className={chip + ' whitespace-nowrap !px-0.5'}
        onClick={inspect}
        aria-pressed={!!prior}
      >
        {prior ? <RotateCcw size={14} /> : <ZoomIn size={14} />}
        {prior
          ? t('返回原景', 'Return')
          : value.asset
            ? t('灯头近景', 'Inspect bulb')
            : t('夹具近景', 'Inspect')}
      </button>
    </div>
  )
}

function LeafLights({
  value,
  apply,
}: {
  value: LightSettings
  apply: (patch: Partial<LightSettings>) => void
}) {
  const t = useText()
  const [error, setError] = useState('')
  const cover = value.foliage!
  const density = cover.density ?? 1
  const resample = (amount: number, seed: number) => {
    const id = value.surfaceTargets[0]
    const draft = useLightDraft.getState()
    const level = layoutLevel(value, useScene.getState().nodes)
    if (!id || !level || !isFoliage(value.quickMount)) return
    try {
      const layout = traceFoliage(
        id,
        level,
        value.quickMount,
        { ...value, seed },
        { ...cover, density: amount },
        'id' in value ? String(value.id) : draft.nodeId,
      )
      apply({ ...layout, seed })
      setError('')
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }
  return (
    <div className="space-y-2">
      <LightSlider
        label={t('密度', 'Density')}
        min={5}
        max={100}
        step={1}
        precision={0}
        unit="%"
        value={Math.round(density * 50)}
        onChange={() => {}}
        onCommit={(v) => resample(v / 50, value.seed)}
      />
      {error && (
        <p role="alert" className="text-xs text-red-500">
          {error}
        </p>
      )}
    </div>
  )
}

export function InstallParameters({
  tab,
  value,
  apply,
  preview = apply,
}: {
  tab: StrandTab
  value: LightSettings
  apply: (p: Partial<LightSettings>) => void
  preview?: (p: Partial<LightSettings>) => void
}) {
  const t = useText()
  const shape = tab === 'shape'
  if (!shape && tab !== 'product') return null
  if (value.foliage)
    return shape ? (
      <p className="text-xs text-muted-foreground">
        {t('枝叶灯串可在「款式」调节密度。', 'Use Style to adjust foliage density.')}
      </p>
    ) : (
      <LeafLights value={value} apply={apply} />
    )
  const canopy = value.canopy
  const volume =
    value.region.reduce((v, k) => v * k, 1) * (value.regionShape === 'ellipsoid' ? Math.PI / 6 : 1)
  const density = value.distribution === 'count' ? value.count / volume : value.density
  const changeRows = (patch: Partial<Canopy>, save = true) => {
    if (canopy) (save ? apply : preview)({ canopy: { ...canopy, ...patch } })
  }
  const wind = (patch: Partial<NonNullable<LightSettings['winding']>>, save = true) => {
    try {
      const next = columnPatch(value, patch)
      if (save) apply(next)
      else preview(next)
    } catch (error) {
      useLightDraft.setState({ error: error instanceof Error ? error.message : String(error) })
    }
  }
  function slider(
    key:
      | 'sag'
      | 'spacing'
      | 'clipAngle'
      | 'dropSpacing'
      | 'dropLength'
      | 'floorGap'
      | 'stakeDepth'
      | 'angleJitter'
      | 'depthJitter'
      | 'brightness',
    label: string,
    max: number,
    unit: string,
    min = 0,
    factor = 1,
  ) {
    const patch = (v: number) =>
      key === 'sag'
        ? linkedSag(value, v / factor)
        : key === 'clipAngle'
          ? { clipAngle: v < 0 ? -180 - v : 180 - v }
          : key === 'spacing'
            ? { spacing: v / factor, distribution: 'spacing' as const, mountsAtPoints: false }
            : { [key]: v / factor }
    return (
      <LightSlider
        label={label}
        value={
          key === 'clipAngle'
            ? value.clipAngle < 0
              ? -180 - value.clipAngle
              : 180 - value.clipAngle
            : (value[key] ?? (key === 'floorGap' ? 0.08 : 0)) * factor
        }
        min={min}
        max={max}
        step={factor === 1 && unit !== '°' ? 0.01 : 1}
        precision={factor === 1 && unit !== '°' ? 2 : 0}
        unit={unit}
        onChange={(v) => preview(patch(v))}
        onCommit={(v) => apply(patch(v))}
      />
    )
  }
  return (
    <div className="space-y-2">
      {shape && (
        <>
          {!formAllowed(value) &&
            !canopy &&
            !value.winding &&
            value.mode !== 'wrap' &&
            value.curve !== 'sag' &&
            !value.spanKinds?.includes('sag') && (
              <p className="text-xs text-muted-foreground">
                {t(
                  '当前装法不使用线条造型，可在「款式」调整排布。',
                  'Use Style to adjust this layout.',
                )}
              </p>
            )}
          {formAllowed(value) && (
            <LineFormControls value={value} apply={apply} preview={preview} chip={chip} />
          )}
          {canopy && (
            <>
              <div className="flex gap-2">
                {(['parallel', 'fan'] as const).map((pattern) => (
                  <button
                    key={pattern}
                    type="button"
                    className={chip + ' flex-col py-2'}
                    disabled={pattern === 'parallel' && value.points.length === 3}
                    aria-pressed={canopy.pattern === pattern}
                    onClick={() => changeRows({ pattern })}
                  >
                    <svg aria-hidden="true" width="68" height="44" viewBox="0 0 68 44">
                      {[0, 1, 2, 3, 4].map((i) => {
                        const x = i * 14 + 6,
                          end = pattern === 'fan' ? 34 : x
                        return (
                          <g key={i}>
                            <path
                              stroke="currentColor"
                              fill="none"
                              opacity=".7"
                              d={'M' + x + ' 40L' + end + ' 4'}
                            />
                            {[0.3, 0.68].map((u) => (
                              <circle
                                key={u}
                                fill="#ffce70"
                                cx={x + (end - x) * u}
                                cy={40 - 36 * u}
                                r="2.3"
                              />
                            ))}
                          </g>
                        )
                      })}
                    </svg>
                    {pattern === 'parallel' ? t('平行', 'Parallel') : t('放射', 'Fan')}
                  </button>
                ))}
              </div>
              {canopy.pattern === 'fan' && value.points.length === 4 && (
                <button
                  type="button"
                  className={chip + ' w-full'}
                  onClick={() => changeRows({ flip: !canopy.flip })}
                >
                  {t('更换汇聚端', 'Swap focus')}
                </button>
              )}
              <LightSlider
                label={t('排数', 'Rows')}
                value={canopy.rows}
                min={2}
                max={24}
                step={1}
                precision={0}
                onChange={(rows) => changeRows({ rows }, false)}
                onCommit={(rows) => changeRows({ rows })}
              />
            </>
          )}
          {value.winding && (
            <>
              <div className="flex gap-2">
                {[false, true].map((reverse) => (
                  <button
                    key={String(reverse)}
                    type="button"
                    className={chip + ' flex-col gap-1 py-2'}
                    aria-pressed={value.winding!.reverse === reverse}
                    onClick={() => wind({ reverse })}
                  >
                    <svg
                      aria-hidden="true"
                      width="54"
                      height="48"
                      viewBox="0 0 54 48"
                      className={reverse ? '' : '-scale-x-100'}
                    >
                      <rect
                        x="12"
                        y="1"
                        width="30"
                        height="46"
                        rx="4"
                        fill="currentColor"
                        opacity=".18"
                      />
                      {[0, 13, 26].map((offset) => (
                        <g key={offset} transform={'translate(0,' + offset + ')'}>
                          <path
                            d="M11 17 Q25 18 43 6"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="1.4"
                          />
                          {[
                            [13, 17],
                            [24, 15],
                            [36, 10.5],
                            [43, 6],
                          ].map(([x, y]) => (
                            <circle key={x} cx={x} cy={y} r="2" fill="#ffce70" />
                          ))}
                        </g>
                      ))}
                    </svg>
                    {reverse ? t('右旋', 'Right') : t('左旋', 'Left')}
                  </button>
                ))}
              </div>
              <LightSlider
                label={t('圈数', 'Turns')}
                min={1}
                max={18}
                step={1}
                precision={0}
                value={value.winding.turns}
                onChange={(turns) => wind({ turns }, false)}
                onCommit={(turns) => wind({ turns })}
              />
            </>
          )}
          {!value.lineForm &&
            (value.curve === 'sag' || value.spanKinds?.includes('sag')) &&
            slider('sag', t('整串下垂', 'All spans'), 20, 'm')}
        </>
      )}
      {!shape && (
        <>
          {value.fixture === 'clip' && value.points.length > 1 && (
            <ClipOptions
              key={JSON.stringify([
                value.quickMount,
                value.closed,
                value.anchors[0]?.nodeId,
                value.boundary?.exterior,
                value.boundary?.edge,
              ])}
              value={value}
              apply={apply}
            />
          )}
          {value.fixture === 'clip' &&
            slider('clipAngle', t('夹装角度', 'Clip angle'), 180, '°', -180)}
          {value.fixture === 'stake' && (
            <>
              {slider('stakeDepth', t('入土深度', 'Depth'), 24, 'cm', 0, 100)}
              {slider('angleJitter', t('倾斜 ±', 'Tilt ±'), 45, '°', 0, 180 / Math.PI)}
              {slider('depthJitter', t('深浅变化 ±', 'Depth ±'), 12, 'cm', 0, 100)}
            </>
          )}
          {(value.fixture === 'curtain' || value.fixture === 'icicle') && (
            <>
              <div className="grid grid-cols-4 gap-1">
                {(['even', 'icicle', 'wave', 'alternating'] as const).map((style, j) => {
                  const label = t(
                    ['齐平', '冰条', '波浪', '交替'][j]!,
                    ['Even', 'Icicle', 'Wave', 'Alternating'][j]!,
                  )
                  return (
                    <button
                      type="button"
                      className={chip + ' flex-col py-1'}
                      key={style}
                      aria-pressed={
                        (value.hemStyle ?? (value.fixture === 'icicle' ? 'icicle' : 'even')) ===
                        style
                      }
                      onClick={() => apply({ hemStyle: style })}
                    >
                      <svg viewBox="0 0 48 24" aria-hidden="true" className="w-10">
                        <path stroke="currentColor" opacity=".7" d="M4 2H44" />
                        <path
                          stroke="currentColor"
                          strokeWidth="1.5"
                          d={Array.from(
                            { length: 9 },
                            (_, i) => 'M' + (4 + 5 * i) + ' 2v' + dropFactor(style, i) * 20,
                          ).join(' ')}
                        />
                      </svg>
                      {label}
                    </button>
                  )
                })}
              </div>
              {slider('dropLength', t('垂长', 'Length'), 6, 'm', 0.04)}
              {slider('dropSpacing', t('列距', 'Column spacing'), 100, 'cm', 4, 100)}
              {slider('floorGap', t('最低离地', 'Floor clearance'), 150, 'cm', 0, 100)}
              <label className="flex h-8 cursor-pointer items-center justify-between gap-1 text-xs">
                {t('门口自动留空', 'Keep doorways clear')}
                <input
                  type="checkbox"
                  className="size-4 accent-violet-500"
                  checked={value.skipDoorways !== false}
                  onChange={(e) => apply({ skipDoorways: e.target.checked })}
                />
              </label>
              {value.points.length > 2 && (
                <details>
                  <summary className="cursor-pointer py-1 text-xs font-medium">
                    {t('手动跳过跨段', 'Skip spans')} · {value.skippedSpans?.length ?? 0}
                  </summary>
                  <div className="mt-1 grid max-h-28 grid-cols-3 gap-1 overflow-y-auto">
                    {Array.from(
                      value.points.slice(0, value.closed ? undefined : -1).keys(),
                      (i) => {
                        const skipped = value.skippedSpans ?? []
                        const active = skipped.includes(i)
                        return (
                          <button
                            type="button"
                            key={`span-${i}-${(i + 1) % value.points.length}`}
                            className={chip}
                            aria-pressed={active}
                            onClick={() =>
                              apply({
                                skippedSpans: active
                                  ? skipped.filter((s) => s !== i)
                                  : [...skipped, i],
                              })
                            }
                          >
                            {i + 1}–{((i + 1) % value.points.length) + 1}
                            {active ? ' ✓' : ''}
                          </button>
                        )
                      },
                    )}
                  </div>
                </details>
              )}
            </>
          )}
          {value.mode !== 'scatter' && slider('spacing', t('灯距', 'Spacing'), 150, 'cm', 2, 100)}
          {value.mode === 'scatter' && (
            <LightSlider
              label={t('密度', 'Density')}
              min={1}
              max={100}
              step={1}
              precision={0}
              unit="%"
              value={Math.max(1, Math.min(100, Math.round(Math.sqrt(density * 10))))}
              onChange={(v) => preview({ density: (v * v) / 10, distribution: 'density' })}
              onCommit={(v) => apply({ density: (v * v) / 10, distribution: 'density' })}
            />
          )}
        </>
      )}
      {shape && (
        <>
          {value.mode === 'wrap' && !value.winding && (
            <LightSlider
              label={t('圈数', 'Turns')}
              min={1}
              max={100}
              step={1}
              precision={0}
              value={value.turns}
              onChange={(turns) => preview({ turns })}
              onCommit={(turns) => apply({ turns })}
            />
          )}
          {(value.mode === 'wrap' || value.winding) && (
            <div className="flex gap-1">
              {(['level', 'slope'] as const).map((style) => (
                <button
                  type="button"
                  key={style}
                  className={chip}
                  aria-pressed={(value.winding?.style ?? value.wrapStyle ?? 'slope') === style}
                  onClick={() => (value.winding ? wind({ style }) : apply({ wrapStyle: style }))}
                >
                  {style === 'level' ? t('平绕', 'Level') : t('斜绕', 'Spiral')}
                </button>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  )
}

export function QuickLighting() {
  const t = useText(),
    draft = useLightDraft(),
    s = draft.settings
  const ids = useViewer((v) => v.selection.selectedIds)
  const id = ids.length === 1 ? ids[0] : null
  const host = useScene((state) => (id ? state.nodes[id as AnyNodeId] : null))
  const kind = useViewer(() => mountKind(host))
  const showingViews = useInstallViews((s) => s.open)
  const drawing = useEditor((e) => e.tool === LIGHT_KIND)
  const run = (fn: () => void) => {
    try {
      fn()
    } catch (e) {
      useLightDraft.setState({ error: e instanceof Error ? e.message : String(e) })
    }
  }
  const start = (mode: QuickMode) =>
    run(() => {
      if (drawing && draft.points.length && mode !== 'auto' && !draft.automatic) {
        setDraft({ curve: mode })
        useLightDraft.setState({ quick: mode })
        return
      }
      if (mode === 'auto') {
        if (ids.length) startSelection(ids)
        return
      }
      beginLightDrawing(undefined, mode)
      useLightDraft.setState({ direct: 'line', lockedView: true })
    })
  const adjustCover = (patch: Partial<Cover>) =>
    run(() => previewHost(draft.automatic!, 'outline', undefined, { ...s.foliage!, ...patch }))
  const array = s.canopy
  const ready = array && draft.points.length >= neededSupports(array)
  const flip =
    draft.issue &&
    !draft.nodeId &&
    !draft.shape &&
    !draft.automatic &&
    draft.points.length >= 2 &&
    (!array || ready)
      ? facingWallSupports(draft.points, draft.anchors, !!array, useScene.getState().nodes)
      : null
  const step =
    array &&
    (ready
      ? t('调整排数和下垂，完成安装', 'Set rows and sag to finish')
      : draft.points.length === 2 && array.pattern === 'fan'
        ? t('点选汇聚位置', 'Choose a focus point')
        : draft.canopyPick === 'edge'
          ? draft.points.length
            ? t('点选对面的支撑边', 'Select the opposite edge')
            : t('点选墙顶、屋檐或栅栏', 'Pick a wall, eave or fence')
          : t(
              '选择第' +
                (draft.points.length < 2 ? '一' : '二') +
                '条边的' +
                (draft.points.length % 2 ? '终点' : '起点'),
              'Pick support ' + (draft.points.length + 1),
            ))
  const boundary = s.boundary
  const target = useScene((state) =>
    draft.automatic ? state.nodes[draft.automatic as AnyNodeId] : null,
  )
  const inside = useMemo(
    () => (target?.type === 'fence' ? fenceInside(useScene.getState().nodes, target) : undefined),
    [target],
  )
  const sides = target?.type === 'item' ? pavilionSection(target.asset.id)?.sides : undefined
  const path = useMemo(() => {
    if (target?.type !== 'slab' || s.quickMount !== 'path' || !boundary) return
    try {
      return stakeBoundary(useScene.getState().nodes, target.id, boundary)
    } catch {
      // A changed support can temporarily have no usable edge.
      return
    }
  }, [target, boundary, s.quickMount])
  const adjustEdge = (patch: Partial<Boundary>, targetId = draft.automatic!) =>
    run(() =>
      previewHost(targetId, 'outline', undefined, undefined, {
        ...boundary!,
        ...(s.quickMount === 'rim' && patch.edge !== undefined
          ? { rim: { inset: boundary?.rim?.inset ?? 0, shift: 0 } }
          : {}),
        ...patch,
      }),
    )
  const nextEdge = () => {
    if (!boundary || !draft.automatic) return
    const edge = (boundary.edge + 1) % 512
    if (s.quickMount !== 'path' || boundary.side === 'both') return adjustEdge({ edge })
    const id = draft.automatic
    run(() => {
      const next = stakeBoundary(useScene.getState().nodes, id, { ...boundary, edge })
      adjustEdge({ edge, side: next.edgeSide })
    })
  }
  const focused = draft.direct === 'column' || draft.direct === 'opening'
  const modes = [
    ['bezier', PenTool, t('贝塞尔', 'Bézier')],
    ...(s.fixture === 'stake' || s.fixture === 'icicle' || s.fixture === 'curtain'
      ? []
      : [
          ['sag', UnfoldVertical, t('垂挂', 'Drape')],
          ['straight', Link2, t('拉直', 'Straight')],
        ]),
  ] as [QuickMode, typeof Scan, string][]
  return (
    <div className="space-y-3">
      {!draft.install?.manual && !array && !draft.shape && !draft.automatic && (
        <>
          {!drawing && (
            <div className="space-y-2">
              {host && readLightZones(host).length ? (
                <ZoneButtons host={host} onError={(error) => useLightDraft.setState({ error })} />
              ) : ids.length > 1 || (host && (kind || host.type === 'item')) ? (
                <button
                  type="button"
                  data-install="mount"
                  className="flex min-h-10 w-full items-center justify-center gap-2 rounded-lg bg-violet-600 px-3 text-sm font-medium text-white hover:bg-violet-500"
                  onClick={() => start('auto')}
                >
                  <MousePointer2 size={16} className="shrink-0" />
                  <span className="truncate">
                    {ids.length > 1
                      ? t('批量安装', 'Batch install')
                      : host?.name || t('已选物品', 'Selected object')}
                  </span>
                  <span className="shrink-0">· {t('装灯', 'Install lights')}</span>
                </button>
              ) : (
                <p className="flex items-center gap-2 text-sm">
                  <MousePointer2 size={16} className="shrink-0" />
                  {host
                    ? t('此处可自由绘制', 'Draw a path here')
                    : t('点物品装灯，按住 Shift 多选', 'Pick an object or Shift-click several')}
                </p>
              )}
              <button
                type="button"
                className={chip + ' w-full py-2'}
                data-install="draw"
                onClick={() => start('bezier')}
              >
                <PenTool size={15} /> {t('自由绘制', 'Draw a path')}
              </button>
            </div>
          )}
          {drawing && !draft.points.length && !draft.nodeId && (
            <div className="flex items-center justify-between gap-1 text-sm font-medium">
              <div className="flex items-center gap-1.5">
                <PenTool size={17} /> {t('画灯串', 'Draw lights')}
              </div>
              <span className="text-xs text-muted-foreground">
                {t('右键旋转 · 滚轮缩放', 'Orbit · Zoom')}
              </span>
            </div>
          )}
          {drawing && (
            <div className="flex gap-1.5">
              {modes.map(([mode, Icon, label]) => (
                <button
                  type="button"
                  key={mode}
                  data-install={mode}
                  className={chip + ' py-2'}
                  aria-pressed={draft.quick === mode}
                  onClick={() => start(mode)}
                >
                  <Icon size={15} />
                  {label}
                </button>
              ))}
            </div>
          )}
        </>
      )}
      {!drawing && s.fixture === 'strand' && (
        <button
          type="button"
          data-install="canopy"
          className={chip + ' w-full py-2'}
          onClick={() =>
            run(() => {
              beginLightDrawing(undefined, 'sag')
              useLightDraft.setState({ direct: 'line' })
              setDraft({
                canopy: { pattern: 'parallel', rows: 5, flip: false },
                sag: 0.3,
                spanSag: [],
                spanKinds: [],
                tangents: [],
                closed: false,
                cableVisible: true,
              })
            })
          }
        >
          <Tent size={16} />
          {t('天幕', 'Canopy')}
        </button>
      )}
      {drawing && (
        <>
          <div
            role="status"
            data-testid="light-drawing-step"
            className="flex items-center gap-2 text-xs leading-relaxed"
          >
            <MousePointer2 size={15} className="shrink-0 text-violet-400" />
            {draft.install?.editingLine
              ? t('拖动挂点，单击「固定这条」继续', 'Drag points, then place the line')
              : frameLine(draft) && alreadyPlaced(draft)
                ? t('已固定，调整下一条的范围或位置', 'Placed. Adjust the next range or offset.')
                : draft.install?.parts && !draft.install.part && !draft.install.manual
                  ? draft.settings.closed
                    ? t('沿所选面的外轮廓装灯', 'Follow the face perimeter')
                    : t(
                        '单击放一条，点「完成」保存',
                        'Click to place each line, then Finish to save',
                      )
                  : draft.install?.manual === 'segment'
                    ? t('单击终点固定这条线', 'Click the end to place this line')
                    : draft.install?.manual
                      ? t('已锁定物品', 'Object locked')
                      : draft.direct === 'column'
                        ? t('沿柱身上下拖动，设置缠绕范围', 'Drag vertically on the post')
                        : draft.direct === 'opening' &&
                            (s.fixture === 'curtain' || s.fixture === 'icicle')
                          ? t('拖动下沿调整长度', 'Drag the hem to set length')
                          : step
                            ? step
                            : draft.brush
                              ? draft.brush === 'paint'
                                ? t('涂在叶片上，松开后预览', 'Paint leaves to preview')
                                : t('划过要留空的枝叶', 'Brush to clear leaves')
                              : draft.shape
                                ? t('拖动滑块调整爱心', 'Adjust your heart')
                                : draft.automatic
                                  ? s.winding
                                    ? t(
                                        '拖动上下端调整缠绕范围',
                                        'Drag either end to set the range',
                                      )
                                    : draft.issue
                                      ? t('调整后再安装', 'Adjust before placing')
                                      : s.foliage?.density
                                        ? t('枝叶随机点灯', 'Scatter on leaves')
                                        : t('确认轮廓后安装', 'Confirm placement')
                                  : draft.extension?.count === draft.points.length
                                    ? t(
                                        '原路径已保留，点下一处续画',
                                        'Pick a point to extend the original path',
                                      )
                                    : draft.points.length
                                      ? draft.contour
                                        ? t(
                                            '沿高亮轮廓继续点选',
                                            'Continue on the highlighted outline',
                                          )
                                        : t('继续点选或完成', 'Add a point or finish')
                                      : draft.quick === 'auto'
                                        ? t(
                                            '指向轮廓，单击试装',
                                            'Point at an outline and click to preview',
                                          )
                                        : s.surfaceSnap
                                          ? t(
                                              '点表面放置 · 按住 Alt 可悬挂',
                                              'Click a surface · Hold Alt for free points',
                                            )
                                          : t(
                                              '在指定高度点选或拖出弧线',
                                              'Draw at the specified height',
                                            )}
          </div>
          {draft.automatic && s.quickMount === 'wall' && (
            <WallClearance value={s} issue={draft.issue} />
          )}
          {flip && (
            <button
              type="button"
              className={chip + ' w-full'}
              onClick={() =>
                useLightDraft.setState({ ...flip, error: '', issue: '', feedback: null })
              }
            >
              <RotateCcw size={15} />
              {t('换到相对墙面', 'Use facing wall surfaces')}
            </button>
          )}
          {array && draft.points.length === 0 && (
            <div className="flex gap-1">
              {(['edge', 'point'] as const).map((canopyPick) => (
                <button
                  type="button"
                  key={canopyPick}
                  className={chip}
                  aria-pressed={draft.canopyPick === canopyPick}
                  onClick={() => useLightDraft.setState({ canopyPick, error: '', issue: '' })}
                >
                  {canopyPick === 'edge' ? t('选支撑边', 'Pick edges') : t('选挂点', 'Pick points')}
                </button>
              ))}
            </div>
          )}
          {!array &&
            draft.points.length === 1 &&
            draft.anchors[0]?.normal &&
            s.fixture === 'strand' &&
            draft.quick === 'bezier' && (
              <button
                type="button"
                className={chip + ' w-full'}
                onClick={() => run(() => previewHeart())}
              >
                <Heart size={15} />
                {t('以此为中心画爱心', 'Heart here')}
              </button>
            )}
          {draft.shape && (
            <>
              <SliderControl
                label={t('宽度', 'Width')}
                value={draft.shape.width}
                min={0.15}
                max={5}
                step={0.05}
                precision={2}
                unit="m"
                onChange={(v) => run(() => previewHeart(v, draft.shape!.angle))}
              />
              <SliderControl
                label={t('旋转', 'Rotation')}
                value={draft.shape.angle}
                min={-180}
                max={180}
                step={1}
                precision={0}
                unit="°"
                onChange={(v) => run(() => previewHeart(draft.shape!.width, v))}
              />
            </>
          )}
          {draft.automatic &&
            (target?.type === 'window' || target?.type === 'door') &&
            s.frameSeat && (
              <FramePosition
                host={target}
                value={s}
                chip={chip}
                apply={(seat) => run(() => adjustFrameSeat(target.id, seat))}
              />
            )}
          {draft.automatic && target?.type === 'fence' && s.quickMount === 'fence' && (
            <RailSection
              host={target}
              inside={inside}
              value={s}
              chip={chip}
              apply={(seat) => run(() => adjustRailSeat(target.id, seat))}
            />
          )}
          {draft.automatic &&
            !draft.install?.parts &&
            (!draft.install || draft.install.scope === 'single') &&
            !draft.extra &&
            !s.foliage &&
            !s.winding && (
              <button type="button" className={chip + ' w-full'} onClick={() => run(extendGuide)}>
                <PenTool size={14} />
                {t('用贝塞尔接着画', 'Extend with Bézier')}
              </button>
            )}
          {!draft.install && draft.automatic && ['window', 'door'].includes(s.quickMount ?? '') && (
            <FlipFace
              flip={() =>
                run(() =>
                  previewHost(
                    draft.automatic!,
                    frameRange(s),
                    undefined,
                    undefined,
                    undefined,
                    -Math.sign(s.anchors[0]!.localPosition[2]),
                  ),
                )
              }
            />
          )}
          {draft.automatic &&
            ['window', 'door'].includes(s.quickMount ?? '') &&
            !['curtain', 'icicle'].includes(s.fixture) && (
              <FramePicker
                id={draft.automatic}
                value={s}
                buttonClass={chip}
                choose={(range) => run(() => previewHost(draft.automatic!, range))}
              />
            )}
          {draft.automatic && boundary && (
            <div className="space-y-2">
              {s.quickMount === 'wall' ? (
                <WallSelector id={draft.automatic} value={s} select={adjustEdge} />
              ) : s.quickMount === 'path' && !path?.paired ? (
                <span className="text-muted-foreground text-xs">
                  {t('当前边', 'Selected edge')}
                </span>
              ) : s.quickMount === 'path' ? (
                <div className="flex gap-1">
                  {(['left', 'right', 'both'] as const).map((side, i) => (
                    <button
                      type="button"
                      key={side}
                      className={chip}
                      aria-pressed={boundary.side === side}
                      onClick={() => adjustEdge({ side })}
                    >
                      {t(['左侧', '右侧', '双侧'][i]!, ['Left', 'Right', 'Both'][i]!)}
                    </button>
                  ))}
                </div>
              ) : boundary.rim?.open ? null : sides && boundary.spans ? (
                <>
                  <div className="flex gap-1">
                    {[1, boundary.spans === sides ? 2 : Math.max(2, boundary.spans), sides].map(
                      (spans, i) => (
                        <button
                          type="button"
                          key={spans}
                          className={chip}
                          aria-pressed={spans === boundary.spans}
                          onClick={() =>
                            adjustEdge({ range: spans === sides ? 'loop' : 'edge', spans })
                          }
                        >
                          {t(['单跨', '连续', '整圈'][i]!, ['Single', 'Multiple', 'Loop'][i]!)}
                        </button>
                      ),
                    )}
                  </div>
                  {boundary.spans > 1 && boundary.spans < sides && (
                    <SliderControl
                      label={t('跨数', 'Spans')}
                      value={boundary.spans}
                      min={2}
                      max={sides - 1}
                      unit=""
                      step={1}
                      precision={0}
                      onChange={(spans) => adjustEdge({ spans })}
                    />
                  )}
                </>
              ) : (
                <div className="flex gap-1">
                  <button
                    type="button"
                    className={chip}
                    aria-pressed={boundary.range === 'loop'}
                    onClick={() => adjustEdge({ range: 'loop' })}
                  >
                    {s.quickMount === 'rim' ? t('整圈', 'Loop') : t('全部', 'All edges')}
                  </button>
                  <button
                    type="button"
                    className={chip}
                    aria-pressed={boundary.range === 'edge'}
                    onClick={() => adjustEdge({ range: 'edge' })}
                  >
                    {t('这一边', 'This edge')}
                  </button>
                </div>
              )}
              {s.quickMount === 'eave' && (
                <EaveSelector id={draft.automatic} boundary={boundary} select={adjustEdge} />
              )}
              {sides && boundary.spans && boundary.spans > 1 && (
                <button
                  type="button"
                  className={chip + ' w-full'}
                  aria-pressed={boundary.reverse}
                  onClick={() => adjustEdge({ reverse: !boundary.reverse })}
                >
                  {t('反向延伸', 'Reverse direction')}
                </button>
              )}
              {s.quickMount !== 'wall' &&
                s.quickMount !== 'eave' &&
                !boundary.rim?.open &&
                (boundary.range === 'edge' || s.quickMount === 'path') && (
                  <button type="button" className={chip + ' w-full'} onClick={nextEdge}>
                    {t('切换到下一边', 'Next edge')}
                  </button>
                )}
              {s.quickMount === 'rim' ? (
                <RimControls id={draft.automatic} value={s} select={adjustEdge} chip={chip} />
              ) : (
                <SliderControl
                  label={
                    s.quickMount === 'wall' ? t('离墙距离', 'Wall offset') : t('距边缘', 'Offset')
                  }
                  value={Math.round(boundary.distance * 100)}
                  min={boundary.taut ? 0 : 2}
                  max={80}
                  unit="cm"
                  step={1}
                  precision={0}
                  onChange={(v) => adjustEdge({ distance: v / 100 })}
                />
              )}
            </div>
          )}
          {draft.automatic && s.foliage?.density && (
            <div className="space-y-2">
              {draft.nodeId && (
                <button
                  type="button"
                  className={chip + ' w-full touch-none select-none'}
                  aria-pressed={draft.showOriginal}
                  onPointerDown={(e) => {
                    if (e.button !== 0) return
                    e.currentTarget.setPointerCapture(e.pointerId)
                    useLightDraft.setState({ showOriginal: true })
                  }}
                  onLostPointerCapture={() => useLightDraft.setState({ showOriginal: false })}
                  onKeyDown={(e) => {
                    if (e.key === ' ' || e.key === 'Enter') {
                      e.preventDefault()
                      e.stopPropagation()
                      useLightDraft.setState({ showOriginal: true })
                    }
                  }}
                  onKeyUp={(e) => {
                    if (e.key === ' ' || e.key === 'Enter')
                      useLightDraft.setState({ showOriginal: false })
                  }}
                  onBlur={() => useLightDraft.setState({ showOriginal: false })}
                >
                  {draft.showOriginal
                    ? t('原来的灯串', 'Original')
                    : t('按住看原来', 'Hold for original')}
                </button>
              )}
              {s.quickMount === 'bush' && (
                <div className="flex gap-1">
                  <button
                    type="button"
                    className={chip}
                    aria-pressed={!s.foliage.cells && !draft.brush}
                    onClick={() => {
                      if (s.foliage?.cells) {
                        adjustCover({ cells: undefined })
                        if (!useLightDraft.getState().settings.foliage?.cells)
                          useLightDraft.setState({
                            brushHistory: [...draft.brushHistory.slice(-19), s],
                          })
                      }
                      useLightDraft.setState({ brush: null, error: '' })
                    }}
                  >
                    <Shrub size={14} />
                    {t('整株', 'Whole')}
                  </button>
                  {(['paint', 'erase'] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      aria-pressed={draft.brush === mode}
                      className={chip}
                      onClick={() =>
                        useLightDraft.setState({
                          brush: draft.brush === mode ? null : mode,
                          error: '',
                        })
                      }
                    >
                      {mode === 'paint' ? (
                        <>
                          <Brush size={14} />
                          {t('涂抹', 'Paint')}
                        </>
                      ) : (
                        <>
                          <Eraser size={14} />
                          {t('擦除', 'Erase')}
                        </>
                      )}
                    </button>
                  ))}
                  <button
                    type="button"
                    aria-label={t('撤回一笔', 'Undo stroke')}
                    className={chip + ' max-w-8'}
                    onClick={undoLightPoint}
                    disabled={!draft.brushHistory.length}
                  >
                    <Undo2 size={14} />
                  </button>
                </div>
              )}
              {s.quickMount !== 'wreath' && (
                <>
                  <SliderControl
                    label={s.quickMount === 'vine' ? t('起点', 'Start') : t('下边界', 'Start')}
                    value={Math.round(s.foliage.bottom * 100)}
                    min={0}
                    max={Math.round(s.foliage.top * 100) - 6}
                    unit="%"
                    step={1}
                    precision={0}
                    onChange={(v) => adjustCover({ bottom: v / 100 })}
                  />
                  <SliderControl
                    label={s.quickMount === 'vine' ? t('终点', 'End') : t('上边界', 'End')}
                    value={Math.round(s.foliage.top * 100)}
                    min={Math.round(s.foliage.bottom * 100) + 6}
                    max={100}
                    unit="%"
                    step={1}
                    precision={0}
                    onChange={(v) => adjustCover({ top: v / 100 })}
                  />
                </>
              )}
              <SliderControl
                label={t('藏入枝叶', 'Inset')}
                value={s.foliage.inset * 100}
                min={0}
                max={12}
                unit="cm"
                step={0.1}
                precision={1}
                onChange={(v) => adjustCover({ inset: v / 100 })}
              />
            </div>
          )}
          {!array &&
            !draft.shape &&
            !draft.automatic &&
            !draft.install?.manual &&
            !draft.contour &&
            draft.quick !== 'auto' &&
            s.fixture !== 'stake' && (
              <div className="flex gap-1">
                <button
                  type="button"
                  className={chip}
                  aria-pressed={s.surfaceSnap}
                  onClick={() => setDraft({ surfaceSnap: true })}
                >
                  {t('吸附实物', 'On surface')}
                </button>
                <button
                  type="button"
                  className={chip}
                  aria-pressed={!s.surfaceSnap}
                  onClick={() => setDraft({ surfaceSnap: false })}
                >
                  {t('指定高度', 'Set height')}
                </button>
              </div>
            )}
          {!s.surfaceSnap && (
            <SliderControl
              label={t('离地', 'Height')}
              value={draft.elevation}
              min={0}
              max={20}
              step={0.05}
              precision={2}
              unit="m"
              onChange={(elevation) => useLightDraft.setState({ elevation })}
            />
          )}
          {focused && draft.automatic && (
            <div className="flex gap-1.5">
              <button className={chip} type="button" onClick={framePickedHost}>
                <Scan size={14} />
                {draft.direct === 'column'
                  ? t('看全柱子', 'Frame post')
                  : t('正对边框', 'Face frame')}
              </button>
              <button className={chip} type="button" onClick={() => switchInstallView('restore')}>
                <RotateCcw size={14} />
                {t('恢复视角', 'Restore')}
              </button>
            </div>
          )}
          {draft.points.length > 0 && !focused && (
            <div className="flex gap-1">
              {(
                [
                  ['suggest', Scan, t('选景', 'Views')],
                  ['front', View, t('正视', 'Front')],
                  ['top', ArrowDownToLine, t('鸟瞰', 'Top')],
                  ['side', Move3d, t('侧视', 'Side')],
                  ['restore', RotateCcw, t('恢复', 'Restore')],
                ] as const
              ).map(([mode, Icon, title]) => (
                <button
                  type="button"
                  key={mode}
                  title={title}
                  className={chip + ' flex-col py-1'}
                  aria-pressed={mode === 'suggest' ? showingViews : undefined}
                  onClick={() =>
                    mode === 'suggest' ? toggleInstallViews() : switchInstallView(mode)
                  }
                >
                  <Icon size={15} />
                  {title}
                </button>
              ))}
            </div>
          )}
          {(draft.points.length > 0 || !!draft.install?.lines?.length) && <InstallViews />}
          {draft.automatic && (s.quickMount === 'wall' || s.quickMount === 'eave') && (
            <HeightStrip
              value={s}
              apply={(patch) => useLightDraft.setState({ settings: { ...s, ...patch }, ...patch })}
            />
          )}
          {!array &&
            !draft.shape &&
            !draft.automatic &&
            draft.extension?.count !== draft.points.length &&
            draft.points.length > 2 && (
              <button
                type="button"
                className={chip + ' w-full'}
                aria-pressed={s.closed}
                onClick={() => setDraft({ closed: !s.closed })}
              >
                {t('闭合路径', 'Close path')}
              </button>
            )}
        </>
      )}
    </div>
  )
}

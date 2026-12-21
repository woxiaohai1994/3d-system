'use client'
import { type AnyNodeId, useScene, resolveLevelId, interpolatePathPoint } from '@pascal-app/core'
import { ChoiceMenu, Choice } from '@pascal-app/editor/ui/dropdown-menu'
import { Check, Minus } from 'lucide-react'
import { LightSlider } from './light-slider'
import { useText } from './controls'
import { frameRange, openingExteriorSide } from './frame-guide'
import {
  choosePart,
  chooseFace,
  faceOf,
  hasOutside,
  opening,
  installationRows,
  updateScope,
  toggleTarget,
  type InstallScope,
} from './install-plan'
import { previewHost } from './quick-install'
import { setDraft, useLightDraft } from './store'
import { useRef } from 'react'
import type { LightSettings } from './schema'
import { VerticalSlider } from './vertical-slider'
import { lineHeight, liftLine } from './placed-edit'

const tab =
  'flex min-w-0 flex-1 items-center justify-center gap-1 rounded-md py-1.5 text-xs font-medium text-muted-foreground hover:bg-accent hover:text-foreground aria-pressed:bg-violet-400/20 aria-pressed:text-foreground aria-pressed:ring-1 aria-pressed:ring-violet-400/60'
const strip = 'flex gap-1 rounded-lg bg-foreground/5 p-1'
export function InstallScopeControls() {
  const d = useLightDraft()
  const startHeight = useRef<LightSettings | null>(null)
  const cfg = d.install
  const t = useText()
  const nodes = useScene((s) => s.nodes)
  if (!cfg) return null
  const host = nodes[(d.automatic ?? cfg.selected[0]) as AnyNodeId]
  if (!host) return null
  const rows = installationRows(d, nodes)
  const part = cfg.parts?.find((p) => p.key === cfg.part)
  const run = (fn: () => void) => {
    try {
      fn()
    } catch (e) {
      useLightDraft.setState({ error: e instanceof Error ? e.message : String(e) })
    }
  }
  const adjustHeight = (height: number) => {
    if (!cfg.face?.section) return
    const c = cfg.face.corners
    const fraction = height / (100 * (c[2]![1] - c[0]![1]))
    chooseFace({
      ...cfg.face,
      section: [
        interpolatePathPoint(c[0]!, c[3]!, fraction),
        interpolatePathPoint(c[1]!, c[2]!, fraction),
      ],
    })
    updateScope({ editingLine: true })
  }
  const choices: [InstallScope['scope'], string][] = [['single', t('当前', 'Single')]]
  if (cfg.selected.length > 1) choices.push(['selected', t('所选', 'Selection')])
  if (opening(host) && hasOutside(host, nodes))
    choices.push(
      ['facade', t('同立面', 'Facade')],
      ['level', t('本层', 'Floor')],
      ['building', t('整栋', 'Building')],
    )
  if (part && cfg.parts!.some((p) => p !== part && p.kind === part.kind))
    choices.push(['parts', t('同类部件', 'Matching parts')])
  const outside = opening(host) && hasOutside(host, nodes)
  const side = opening(host) ? faceOf(host, nodes, d.settings) : cfg.flip ? -1 : 1
  const installed = rows.some((r) => r.reason === '已有灯串') || cfg.includeExisting
  return (
    <div data-install-scope="" className="space-y-2">
      {cfg.parts && (
        <>
          {!!cfg.parts.length && (
            <div className="flex items-center gap-3 text-xs">
              <span>{t('模型部件', 'Part')}</span>
              <ChoiceMenu
                aria-label={t('模型部件', 'Part')}
                value={part?.key ?? 'manual'}
                className="min-w-0 flex-1"
                onPick={(value) => run(() => choosePart(cfg.parts!.find((p) => p.key === value)))}
              >
                {cfg.parts.map((p, i) => (
                  <Choice key={p.key} value={p.key}>
                    {i + 1} · {p.label}
                  </Choice>
                ))}
                <Choice value="manual">{t('自选表面', 'Pick surface')}</Choice>
              </ChoiceMenu>
            </div>
          )}
          {!part && (
            <>
              {!!cfg.rows?.length && d.settings.fixture !== 'stake' && !d.settings.closed && (
                <fieldset className={strip} aria-label={t('识别范围', 'Recognition')}>
                  {([false, true] as const).map((local) => (
                    <button
                      type="button"
                      key={String(local)}
                      className={tab}
                      aria-pressed={!!cfg.localOnly === local}
                      onClick={() => {
                        if (!!cfg.localOnly === local) return
                        choosePart()
                        updateScope({ localOnly: local })
                      }}
                    >
                      {local ? t('局部', 'Local') : t('整体', 'Whole')}
                    </button>
                  ))}
                </fieldset>
              )}
              {d.settings.fixture !== 'stake' && (
                <div className={strip}>
                  <button
                    className={tab}
                    type="button"
                    aria-pressed={(!cfg.manual || cfg.manual === 'segment') && !d.settings.closed}
                    onClick={() => run(() => (cfg.face ? chooseFace(cfg.face) : choosePart()))}
                  >
                    {t('线', 'Line')}
                  </button>
                  <button
                    className={tab}
                    type="button"
                    aria-pressed={!cfg.manual && d.settings.closed}
                    disabled={!cfg.face}
                    onClick={() => run(() => chooseFace(cfg.face!, true))}
                  >
                    {t('面', 'Face')}
                  </button>
                </div>
              )}
              {!cfg.manual && !d.settings.closed && d.points.length === 2 && cfg.face && (
                <>
                  {cfg.face.stations && cfg.face.section && d.settings.lineStations ? (
                    <LightSlider
                      label={t('安装高度', 'Mount height')}
                      unit="cm"
                      precision={1}
                      step={0.1}
                      min={0}
                      max={(cfg.face.corners[2]![1] - cfg.face.corners[0]![1]) * 100}
                      value={(cfg.face.section![0][1] - cfg.face.corners[0]![1]) * 100}
                      onChange={adjustHeight}
                      onCommit={adjustHeight}
                    />
                  ) : (
                    <VerticalSlider
                      height={lineHeight({ ...d.settings, points: d.points })}
                      move={(dy, live) => {
                        const start = startHeight.current ?? {
                          ...d.settings,
                          points: d.points,
                          anchors: d.anchors,
                        }
                        startHeight.current = live ? start : null
                        run(() => {
                          setDraft(liftLine(start, dy, resolveLevelId(host, nodes)))
                          updateScope({ editingLine: true })
                        })
                      }}
                    />
                  )}
                  <button
                    type="button"
                    className={tab + ' w-full'}
                    aria-pressed={!!cfg.editingLine}
                    onClick={() => updateScope({ editingLine: !cfg.editingLine })}
                  >
                    {cfg.editingLine
                      ? t('恢复跟随鼠标', 'Follow pointer')
                      : t('微调挂点', 'Adjust supports')}
                  </button>
                </>
              )}
              <div className={strip}>
                <button
                  type="button"
                  className={tab}
                  aria-pressed={cfg.manual === 'line'}
                  onClick={() => run(() => choosePart(undefined, false, 'line'))}
                >
                  {t('沿表面画线', 'Trace surface')}
                </button>
                <button
                  type="button"
                  className={tab}
                  aria-pressed={cfg.manual === 'rectangle'}
                  onClick={() => run(() => choosePart(undefined, false, 'rectangle'))}
                >
                  {t('两点框选', 'Rectangle')}
                </button>
              </div>
              <p className="text-xs text-muted-foreground">
                {!cfg.manual || cfg.manual === 'segment'
                  ? null
                  : cfg.manual === 'rectangle'
                    ? t(
                        '在同一面点两个对角，按第一点所在平面贴合。',
                        'Pick opposite corners on the same face.',
                      )
                    : t('只吸附当前物品。', 'Snaps only to this object.')}
              </p>
            </>
          )}
        </>
      )}
      {(opening(host) || part) && (
        <div className={strip}>
          {[1, -1].map((v) => (
            <button
              key={v}
              type="button"
              className={tab}
              aria-pressed={side === v}
              onClick={() =>
                run(() => {
                  if (side === v) return
                  if (opening(host))
                    previewHost(
                      host.id,
                      frameRange(d.settings),
                      undefined,
                      undefined,
                      undefined,
                      openingExteriorSide(nodes, host) * v,
                    )
                  else if (part) updateScope({ flip: v < 0 })
                })
              }
            >
              {outside
                ? v === 1
                  ? t('室外', 'Outside')
                  : t('室内', 'Inside')
                : v === 1
                  ? t('正面', 'Front')
                  : t('背面', 'Back')}
            </button>
          ))}
        </div>
      )}
      {choices.length > 1 && (
        <div className={strip}>
          {choices.map(([key, label]) => (
            <button
              key={key}
              type="button"
              className={tab}
              aria-pressed={cfg.scope === key}
              onClick={() => updateScope({ scope: key, excluded: [], includeExisting: false })}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      {(rows.length > 1 || rows[0]?.reason) && (
        <>
          <div className="max-h-32 space-y-0.5 overflow-y-auto rounded-lg border border-border p-1">
            {rows.map((r, i) => {
              const disabled = !!r.reason && r.reason !== '已排除'
              const n = nodes[r.id as AnyNodeId]
              const floor = n && nodes[resolveLevelId(n, nodes) as AnyNodeId]
              return (
                <button
                  key={r.key}
                  type="button"
                  aria-pressed={!!r.settings}
                  disabled={disabled}
                  title={r.reason || r.label}
                  className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-xs hover:bg-accent disabled:opacity-60"
                  onClick={() => toggleTarget(r)}
                >
                  {r.settings ? (
                    <Check size={13} className="shrink-0 text-emerald-400" />
                  ) : (
                    <Minus size={13} className="shrink-0" />
                  )}
                  <span className="truncate">
                    {i + 1} ·{' '}
                    {floor?.type === 'level' && opening(n) ? floor.level + 1 + 'F · ' : ''}
                    {r.label}
                    {opening(n)
                      ? ' ' +
                        Number(n.width.toFixed(2)) +
                        ' × ' +
                        Number(n.height.toFixed(2)) +
                        ' m'
                      : ''}
                  </span>
                  {r.reason && (
                    <span className="ml-auto max-w-28 truncate text-muted-foreground">
                      {r.reason}
                    </span>
                  )}
                </button>
              )
            })}
          </div>
          {installed && (
            <label className="flex items-center gap-2 text-xs">
              <input
                type="checkbox"
                checked={!!cfg.includeExisting}
                onChange={(e) => updateScope({ includeExisting: e.target.checked })}
              />
              {t('已有灯串的部位也添加', 'Include lit targets')}
            </label>
          )}
        </>
      )}
    </div>
  )
}

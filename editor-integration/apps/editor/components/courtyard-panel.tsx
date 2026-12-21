'use client'
import { Choice, ChoiceMenu } from '@pascal-app/editor/ui/dropdown-menu'
import { type AnyNodeId, emitter, useScene } from '@pascal-app/core'
import type { BuildingNode, LevelNode } from '@pascal-app/core/schema'
import { useEditor, useViewer } from '@pascal-app/editor'
import { isStringLight, PLUGIN_ID } from '@xiaohai/pascal-string-lights/schema'
import { washSettings } from '@xiaohai/pascal-string-lights/wash-settings'
import { Camera, Lightbulb } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Vector3 } from 'three'
import {
  type Home,
  homeChanges,
  homeOf,
  levelsOf,
  names,
  type Piece,
  recipes,
} from '@/lib/backlot/courtyard'

const views = {
  全景: [[0, 9.5, 39], [0, 2, 2], 40],
  正面: [[-6, 5.9, 23], [0, 3.7, 3], 20],
  门廊: [[-3, 2.8, 12.8], [0, 2.2, 5], 8.5],
  后院: [[-6.7, 7.8, -22], [0, 2.45, -7], 22],
  后廊: [[1.8, 3.2, -12.6], [0, 1.48, -5], 8],
  户型: [[0, 18, 0.04], [0, 0, 0], 17],
  壁炉: [[-1.15, 1.77, 0], [-5, 1.67, 0], 4.8],
} as const
type View = keyof typeof views | string
function focus(b: BuildingNode, ground: LevelNode, key: View) {
  const porch = homeOf(b)?.porch
  const tall = key === '门廊' && (porch === 'gallery' || porch === 'tall')
  const [eye, target, viewWidth] =
      homeOf(b)?.fixed?.views[key] ??
      (tall ? ([[-3, 4.2, 13.4], [0, 3.55, 5], 11.2] as const) : views[key as keyof typeof views]),
    v = useViewer.getState(),
    ed = useEditor.getState()
  ed.setMode('select')
  ed.setViewMode('3d')
  v.setSelection({ buildingId: b.id, levelId: ground.id, selectedIds: [] })
  v.setLevelMode(key === '户型' ? 'solo' : 'stacked')
  const world = (p: readonly number[]) => {
    const point = new Vector3(p[0], p[1], p[2])
    if (key !== '全景')
      point.applyAxisAngle(new Vector3(0, 1, 0), b.rotation[1]).add(new Vector3(...b.position))
    return point.toArray()
  }
  emitter.emit('camera-controls:apply-pose', {
    projection: v.cameraMode,
    position: world(eye),
    target: world(target),
    viewWidth,
  })
}
const chip =
  'rounded-md border border-transparent bg-secondary px-1.5 py-2 font-medium text-xs hover:bg-accent disabled:opacity-40 aria-pressed:border-primary/60 aria-pressed:bg-primary/10 aria-pressed:text-primary'
const tabnames = ['建筑', '室内', '庭院', '灯饰']
export default function CourtyardPanel() {
  const nodes = useScene((s) => s.nodes)
  const active = useViewer((s) => s.selection.buildingId)
  const houses = Object.values(nodes).filter(
    (n): n is BuildingNode => n.type === 'building' && !!homeOf(n),
  )
  const b = houses.find((h) => h.id === active) ?? houses[0]
  const [requestedTab, setTab] = useState(0)
  const tab = b && homeOf(b)?.fixed && requestedTab === 0 ? 1 : requestedTab
  useEffect(() => {
    const editor = useEditor.getState()
    if (editor.mode === 'build') editor.setMode('select')
  }, [])
  if (!b) return null
  const levels = levelsOf(nodes, b),
    ground = levels[0]
  if (!ground || levels[1]?.level !== 1 || ground.level !== 0)
    return <p className="p-4 text-sm">缺少原有楼层，请撤销楼层更改。</p>
  const h = homeOf(b)!
  const wash =
    washSettings.safeParse(b.metadata.wallWash).data ?? washSettings.parse({ enabled: false })
  const change = (patch: Partial<Home>) => {
    const v = useViewer.getState()
    if (patch.plan === null && v.levelMode === 'solo') v.setLevelMode('stacked')
    v.setSelection({ buildingId: b.id, levelId: ground.id, selectedIds: [] })
    const scene = useScene.getState()
    scene.applyNodeChanges(homeChanges(scene.nodes, b, { ...h, ...patch }))
  }
  function choices<K extends keyof Home>(
    title: string,
    key: K,
    options: Home[K][],
    empty = '无',
    compact = false,
  ) {
    return (
      <section className="grid gap-2">
        <h3 className="font-medium text-sm">{title}</h3>
        <div className={`grid gap-2 ${compact ? 'grid-cols-3' : 'grid-cols-2'}`}>
          {options.map((value) => {
            const piece = value as Piece | null
            const restricted = !h.upper && (piece === 'tall' || piece === 'gallery')
            return (
              <button
                key={piece ?? 'none'}
                type="button"
                disabled={restricted}
                title={restricted ? '请先选择二层' : undefined}
                aria-pressed={h[key] === value}
                onClick={() => change({ [key]: value })}
                className={
                  compact
                    ? chip
                    : 'overflow-hidden rounded-lg border border-border bg-secondary pb-1.5 font-medium text-xs hover:bg-accent disabled:opacity-40 aria-pressed:border-primary aria-pressed:bg-primary/10 aria-pressed:text-primary'
                }
              >
                {piece && !compact && (
                  <img
                    src={`/backlot/courtyard/${piece}.jpg`}
                    alt=""
                    className="mb-1.5 aspect-[1.85] w-full object-cover"
                  />
                )}
                {piece ? names[piece] : empty}
              </button>
            )
          })}
        </div>
      </section>
    )
  }
  return (
    <div data-courtyard className="flex h-full min-h-0 flex-col text-foreground">
      <div className="shrink-0 space-y-3 border-border border-b p-3 pb-0">
        <div className="flex gap-1.5">
          {houses.map((house) => (
            <button
              type="button"
              className={`${chip} flex-1`}
              key={house.id}
              aria-pressed={b.id === house.id}
              onClick={() => {
                const first = levelsOf(nodes, house)[0]
                if (first) focus(house, first, '正面')
              }}
            >
              {house.name}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-1 text-muted-foreground">
          <Camera size={15} />
          {(Object.keys({ ...views, ...h.fixed?.views }) as View[]).map((key) => (
            <button
              key={key}
              type="button"
              className="rounded px-1 py-1 text-xs hover:bg-accent hover:text-foreground disabled:hidden"
              disabled={(!h.plan && key === '户型') || ((!h.plan || !h.hearth) && key === '壁炉')}
              onClick={() => focus(b, ground, key)}
            >
              {key}
            </button>
          ))}
        </div>
        <div className="flex">
          {tabnames.map((label, i) =>
            h.fixed && i === 0 ? null : (
              <button
                className="flex-1 border-transparent border-b-2 pb-2 font-medium text-muted-foreground text-sm aria-pressed:border-primary aria-pressed:text-foreground"
                aria-pressed={tab === i}
                type="button"
                key={label}
                onClick={() => setTab(i)}
              >
                {label}
              </button>
            ),
          )}
        </div>
      </div>
      <div key={tab} className="min-h-0 flex-1 space-y-5 overflow-y-auto p-3 pb-8">
        {tab === 0 && !h.fixed && (
          <>
            <ChoiceMenu
              aria-label="整栋方案"
              value=""
              className="h-9 w-full rounded-md border border-border bg-secondary px-2 text-sm"
              onPick={(pickedValue) => change(recipes[Number(pickedValue)]!)}
            >
              <Choice value="" disabled>
                套用整栋方案…
              </Choice>
              {['松径平房', '红砖双层阳台', '收窄二层 · 仅外景', '石拱入口'].map((label, i) => (
                <Choice key={label} value={i}>
                  {label}
                </Choice>
              ))}
            </ChoiceMenu>
            {choices('楼层', 'upper', [null, 'upper-full', 'upper-half'], '仅一层', true)}
            {choices('首层外墙', 'shell', ['sage', 'brick'])}
            {choices('前门廊', 'porch', ['short', 'stone', 'tall', 'gallery', null], '不装门廊')}
            <p className="text-muted-foreground text-xs leading-5">
              {h.upper
                ? '阳台会配套更换二楼门窗。降为一层时，通高柱廊和双层阳台会换为单层坡顶。'
                : '通高柱廊和双层阳台需先添加二层。'}
            </p>
          </>
        )}
        {tab === 1 && (
          <>
            {choices(
              '首层户型',
              'plan',
              h.fixed ? ['plan-open', 'plan-split'] : ['plan-open', 'plan-split', null],
              '仅外景',
            )}
            {h.plan ? (
              choices('壁炉', 'hearth', ['hearth-ivory', 'hearth-stone', null], '不放壁炉')
            ) : (
              <p className="text-muted-foreground text-xs">外景采用封闭门窗，室内和壁炉不加载。</p>
            )}
          </>
        )}
        {tab === 2 && (
          <>
            {!h.fixed && choices('前院', 'garden', ['garden-flower', 'garden-pine'])}
            {choices('连墙后廊', 'attached', ['deck', 'arbor', 'veranda'])}
            {choices('后院布置', 'back', ['back-lounge', 'back-dining'])}
            {choices('独立庭院建筑', 'free', ['pergola-free', 'gazebo-free', null], '不放凉亭')}
          </>
        )}
        {tab === 3 && (
          <>
            <button
              className={`${chip} w-full`}
              type="button"
              aria-pressed={wash.enabled}
              onClick={() => {
                if (!wash.enabled) {
                  useViewer.getState().setModelAppearance('materials')
                  useViewer.getState().setShading('rendered')
                }
                useScene.getState().updateNode(b.id, {
                  metadata: { ...b.metadata, wallWash: { ...wash, enabled: !wash.enabled } },
                })
              }}
            >
              屋檐洗墙灯 · {wash.enabled ? '开' : '关'}
            </button>
            {levels
              .filter((level) => level.children.some((id) => isStringLight(nodes[id as AnyNodeId])))
              .map((level) => (
                <section key={level.id}>
                  <h3 className="mb-2 font-medium text-sm">
                    {level.level ? '屋顶灯串' : '首层与庭院'}
                  </h3>
                  {level.children.map((id) => {
                    const n: unknown = nodes[id as AnyNodeId]
                    if (!isStringLight(n)) return null
                    return (
                      <button
                        type="button"
                        className="flex w-full items-center gap-2 rounded-md px-1 py-2 text-left text-xs hover:bg-accent"
                        key={id}
                        onClick={() => {
                          const v = useViewer.getState()
                          if (level.level && v.levelMode === 'solo') v.setLevelMode('stacked')
                          v.setSelection({
                            buildingId: b.id,
                            levelId: level.id,
                            selectedIds: [id as AnyNodeId],
                          })
                          useEditor.getState().setActiveSidebarPanel(`${PLUGIN_ID}:panel`)
                        }}
                      >
                        <Lightbulb size={15} className="text-muted-foreground" />
                        {n.name?.replace(`${b.name} · `, '')}
                      </button>
                    )
                  })}
                </section>
              ))}
          </>
        )}
      </div>
    </div>
  )
}

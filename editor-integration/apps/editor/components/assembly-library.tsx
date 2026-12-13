'use client'

import { emitter, type GridEvent, sceneRegistry, useScene } from '@pascal-app/core'
import { useEditor, useViewer } from '@pascal-app/editor'
import { buildingFor } from '@xiaohai/pascal-string-lights/groups'
import { isStringLight } from '@xiaohai/pascal-string-lights/schema'
import { useEffect, useMemo, useState } from 'react'
import { Vector3 } from 'three'
import {
  type Assembly,
  assemblyFootprint,
  collectAssembly,
  type Pose,
  placeAssembly,
  type Summary,
} from '@/lib/assemblies'
import { buildHomes } from '@/lib/backlot/build'
import { districts, makePlan } from '@/lib/backlot/catalog'
import { AssemblyProperties, AssetShelf } from './assembly-properties'
import { modelRequest } from './model-library-provider'
import { useVisit } from './room-visit'

const url = '/api/model-assets/assemblies'
const builtins = [
  ...districts.flatMap((d) => [
    ...d.homes.map((h, index) => ({ name: d.name + ' · ' + h.name, district: d.key, index })),
    { name: d.name + ' · 整街', district: d.key, index: undefined },
  ]),
  { name: '橡树庄园', district: undefined, index: undefined },
]
const button = 'rounded-md bg-primary px-2 py-2 text-primary-foreground'
function PlanPreview({ asset, angle }: { asset: Assembly; angle: number }) {
  const { paths, x: cx, z: cz, size } = useMemo(() => assemblyFootprint(asset), [asset])
  return (
    <div className="rounded-md bg-secondary p-2">
      <svg
        className="h-32 w-full"
        role="img"
        aria-label="组合平面预览"
        viewBox={[-size / 2, -size / 2, size, size].join(' ')}
      >
        <g
          fill="none"
          stroke="currentColor"
          strokeWidth={size / 120}
          strokeLinecap="round"
          transform={'rotate(' + -angle + ') translate(' + -cx + ' ' + -cz + ')'}
        >
          {paths.map((line, i) =>
            line.length === 1 ? (
              <circle key={i} cx={line[0]![0]} cy={line[0]![1]} r={size / 160} />
            ) : (
              <polyline key={i} points={line.map((p) => p.join(',')).join(' ')} />
            ),
          )}
        </g>
        <circle cx="0" cy="0" r={size / 56} fill="#ff9f32" />
      </svg>
      {asset.rootNodeIds.length} 栋 · {Object.keys(asset.nodes).length} 个节点 ·{' '}
      {Object.values(asset.nodes).filter(isStringLight).length} 条灯串
    </div>
  )
}

export default function AssemblyLibrary() {
  const nodes = useScene((s) => s.nodes)
  const readOnly = useScene((s) => s.readOnly)
  const sel = useViewer((s) => s.selection)
  const building =
    buildingFor(nodes, sel.selectedIds[0]) ?? buildingFor(nodes, sel.levelId ?? sel.buildingId)
  const { look } = useVisit()
  const [items, setItems] = useState<Summary[]>([])
  const [query, search] = useState('')
  const [scenery, setScenery] = useState(false)
  const [error, report] = useState('')
  const [busy, setBusy] = useState(false)
  const [draft, setDraft] = useState<{ asset: Assembly; name: string; save: boolean } | null>(null)
  const [pose, setPose] = useState<Pose>({ x: 0, z: 0, degrees: 0 })
  const [pick, setPick] = useState(false)
  useEffect(() => {
    let alive = true
    modelRequest(url)
      .then((list) => {
        if (alive) setItems(list)
      })
      .catch(() => {
        if (alive) report('暂时无法读取个人组合。')
      })
    return () => {
      alive = false
    }
  }, [])
  useEffect(() => {
    if (!pick) return
    const accept = (x: number, z: number) => {
      if (!Number.isFinite(x) || !Number.isFinite(z)) return
      setPose((p) => ({ ...p, x: +x.toFixed(2), z: +z.toFixed(2) }))
      setPick(false)
    }
    const point = ({ position: [x, , z] }: GridEvent) => accept(x, z)
    // In select mode the plan consumes clicks without emitting build-tool grid events.
    const planPoint = (event: PointerEvent) => {
      if (event.button !== 0 || event.altKey || !(event.target instanceof Element)) return
      const g = event.target.closest('svg')?.querySelector<SVGGElement>('[data-floorplan-scene]')
      const matrix = g?.getScreenCTM()
      if (!g || !matrix) return
      const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse())
      const world = new Vector3(p.x, 0, p.y)
      const level = g.dataset.motionPathLevel
      const frame = level && sceneRegistry.nodes.get(level)
      if (frame) frame.localToWorld(world)
      else {
        const root = buildingFor(useScene.getState().nodes, level)
        if (root)
          world
            .applyAxisAngle(new Vector3(0, 1, 0), root.rotation[1])
            .add(new Vector3(...root.position))
      }
      event.preventDefault()
      event.stopPropagation()
      accept(world.x, world.z)
    }
    const cancelPick = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPick(false)
    }
    emitter.on('grid:click', point)
    window.addEventListener('keydown', cancelPick)
    window.addEventListener('pointerdown', planPoint, true)
    return () => {
      window.removeEventListener('pointerdown', planPoint, true)
      emitter.off('grid:click', point)
      window.removeEventListener('keydown', cancelPick)
    }
  }, [pick])
  async function run(fn: () => unknown) {
    setBusy(true)
    report('')
    try {
      await fn()
    } catch (e) {
      report(e instanceof Error ? e.message : '操作失败，请重试。')
    } finally {
      setBusy(false)
    }
  }
  function start(asset: Assembly, name: string, save = false) {
    look(null)
    useEditor.getState().setMode('select')
    setDraft({ asset, name, save })
    setPick(false)
  }
  function make(ids: string[]) {
    run(() =>
      start(collectAssembly(useScene.getState(), ids, scenery), building?.name ?? '我的组合', true),
    )
  }
  const matches = (name: string) => name.toLowerCase().includes(query.trim().toLowerCase())
  return (
    <div className="subtle-scrollbar h-full space-y-3 overflow-y-auto p-3 text-xs [&_button]:rounded-md [&_button]:border [&_button]:border-border [&_button]:px-2 [&_button]:py-2 [&_button:hover]:bg-accent [&_button:disabled]:opacity-40 [&_input]:min-w-0 [&_input]:rounded-md [&_input]:bg-secondary [&_input]:p-2 [&_select]:min-w-0 [&_select]:rounded-md [&_select]:bg-secondary [&_select]:p-2 [&_summary]:cursor-pointer">
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
      {draft ? (
        <fieldset disabled={busy || readOnly} className="space-y-3">
          {draft.save ? (
            <input
              className="w-full"
              aria-label="组合名称"
              maxLength={80}
              value={draft.name}
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
            />
          ) : (
            <h3>{draft.name}</h3>
          )}
          <PlanPreview asset={draft.asset} angle={draft.save ? 0 : pose.degrees} />
          {!draft.save && (
            <>
              <div className="grid grid-cols-3 gap-2">
                {(['x', 'z', 'degrees'] as const).map((key, i) => (
                  <label key={key}>
                    {['X (m)', 'Z (m)', '旋转 (°)'][i]}
                    <input
                      type="number"
                      className="w-full"
                      step={i === 2 ? 15 : 0.1}
                      value={pose[key]}
                      onChange={(e) => setPose({ ...pose, [key]: Number(e.target.value) })}
                    />
                  </label>
                ))}
              </div>
              <button type="button" onClick={() => setPick(!pick)}>
                {pick ? '请点击场景网格 · 再按取消' : '在场景中选位置'}
              </button>
              <p>橙点为落点。当前工程的地块、天气和镜头保持不变。</p>
            </>
          )}
          <div className="flex gap-2">
            <button
              className={button}
              type="button"
              disabled={pick || !draft.name.trim()}
              onClick={() =>
                run(async () => {
                  if (draft.save) {
                    const saved = await modelRequest(url, {
                      method: 'POST',
                      headers: { 'content-type': 'application/json' },
                      body: JSON.stringify({ name: draft.name, graph: draft.asset }),
                    })
                    setItems((list) => [saved, ...list])
                  } else {
                    const ids = placeAssembly(draft.asset, pose)
                    const b = useScene.getState().nodes[ids[0]!]
                    if (b?.type === 'building')
                      useViewer.getState().setSelection({
                        buildingId: b.id,
                        levelId:
                          b.children.find((id): id is `level_${string}` =>
                            id.startsWith('level_'),
                          ) ?? null,
                        selectedIds: [],
                      })
                  }
                  setDraft(null)
                })
              }
            >
              {draft.save ? '保存到模型库' : '放入当前工程'}
            </button>
            <button
              type="button"
              onClick={() => {
                setDraft(null)
                setPick(false)
                report('')
              }}
            >
              取消
            </button>
          </div>
        </fieldset>
      ) : (
        <>
          {building && <AssemblyProperties buildingId={building.id} />}
          <fieldset disabled={busy || readOnly} className="space-y-3">
            <h3 className="font-medium">保存到模型库</h3>
            <div className="flex flex-wrap gap-1">
              <button
                type="button"
                disabled={!building}
                onClick={() => building && make([building.id])}
              >
                当前建筑
              </button>
              <button
                type="button"
                disabled={!sel.selectedIds.length}
                onClick={() => make(sel.selectedIds)}
              >
                选中物件
              </button>
              <button
                type="button"
                onClick={() =>
                  make(
                    Object.values(nodes)
                      .filter((n) => n.type === 'building')
                      .map((n) => n.id),
                  )
                }
              >
                全部建筑
              </button>
            </div>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={scenery}
                onChange={(e) => setScenery(e.target.checked)}
              />
              包含模板道路与远景
            </label>
            <input
              aria-label="搜索组合"
              className="w-full"
              placeholder="搜索组合或街区"
              value={query}
              onChange={(e) => search(e.target.value)}
            />
            {items.length > 0 && <h3>我的组合</h3>}
            {items
              .filter((i) => matches(i.name))
              .map((item) => (
                <button
                  type="button"
                  className="w-full text-left"
                  key={item.id}
                  onClick={() =>
                    run(async () =>
                      start((await modelRequest(url + '?id=' + item.id)).graph, item.name),
                    )
                  }
                >
                  {item.name} · {item.count} 个节点
                </button>
              ))}
            <h3>内置组合</h3>
            <div className="grid gap-1">
              {builtins
                .filter((i) => matches(i.name))
                .map((item) => (
                  <button
                    type="button"
                    className="text-left"
                    key={item.name}
                    onClick={() =>
                      run(() => {
                        const plan = makePlan(item.district ? 'street' : 'oak', item.district)
                        if (item.index !== undefined) plan.onlyLot = item.index
                        const graph = buildHomes(plan) as unknown as Assembly
                        const ids = Object.values(graph.nodes)
                          .filter((n) => n.type === 'building')
                          .map((n) => n.id)
                        start(collectAssembly(graph, ids, scenery), item.name)
                      })
                    }
                  >
                    {item.name}
                  </button>
                ))}
            </div>
            <AssetShelf />
          </fieldset>
        </>
      )}
    </div>
  )
}

import { type AnyNode, type AnyNodeId, useScene } from '@pascal-app/core'
import { useViewer } from '@pascal-app/viewer'
import { useMemo, useState } from 'react'
import { updateLights } from './commands'
import { LightingPresets } from './controls'
import { missingEaves, sides } from './eaves'
import { buildingFor, type Channel, channels, groupsFor, linkedGroups } from './groups'
import { bulbLook, bulbStyles } from './quick-layout'
import { type LightSettings, type StringLightNode } from './schema'
import { type WashSettings, washSettings } from './wash-settings'

type Report = (action: () => void) => void
const button = 'rounded-md bg-secondary px-2 py-1.5 hover:bg-accent'
export function GroupControls({ report }: { report: Report }) {
  const nodes = useScene((s) => s.nodes),
    sel = useViewer((s) => s.selection)
  const selected = sel.selectedIds.length === 1 ? nodes[sel.selectedIds[0] as AnyNodeId] : undefined
  const building = buildingFor(nodes, selected?.id ?? sel.levelId ?? sel.buildingId)
  const host = selected?.type === 'wall' ? selected : building
  const groups = useMemo(() => groupsFor(nodes, building?.id), [nodes, building])
  const [filter, setFilter] = useState<Channel | 'all' | 'selection'>('all')
  const [side, setSide] = useState(0)
  const all = [...groups.values()].flat()
  const lights =
    filter === 'all'
      ? all
      : filter === 'selection'
        ? all.filter((l) => sel.selectedIds.includes(l.id as AnyNodeId))
        : (groups.get(filter) ?? [])
  const apply = (patch: Partial<LightSettings>, visible?: boolean) =>
    report(() =>
      updateLights(
        lights.map((n) => n.id),
        patch,
        visible,
      ),
    )
  const fence = lights.filter((l) => l.mountsAtPoints && groups.get('fence')?.includes(l))
  const draped = (n: StringLightNode) =>
    n.points.some((p) => Math.abs(p[1] - n.points[0]![1]) > 0.04)
  const fixture = washSettings.safeParse(host?.metadata?.wallWash)
  const state = fixture.success ? fixture.data : undefined
  const setWash = (patch: Partial<WashSettings> | null) =>
    report(() => {
      if (!host || useScene.getState().readOnly) return
      const metadata = { ...host.metadata }
      if (!patch) delete metadata.wallWash
      else metadata.wallWash = washSettings.parse({ ...state, ...patch })
      useScene.getState().updateNode(host.id, { metadata })
    })
  const roof = sel.selectedIds.some((id) =>
    ['roof', 'roof-segment'].includes(nodes[id as AnyNodeId]?.type ?? ''),
  )
  return (
    <div className="space-y-3 text-xs [&_select]:max-w-full [&_select]:rounded-md [&_select]:bg-secondary [&_select]:p-1.5 [&_summary]:cursor-pointer">
      {linkedGroups(selected).map((key) => {
        const linked = groups.get(key) ?? []
        if (!linked.length) return null
        const on = linked.some((l) => l.visible)
        return (
          <button
            type="button"
            className={button}
            key={key}
            aria-pressed={on}
            onClick={() =>
              report(() =>
                updateLights(
                  linked.map((l) => l.id),
                  {},
                  !on,
                ),
              )
            }
          >
            {channels[key]} · {on ? '开' : '关'}
          </button>
        )
      })}
      <details>
        <summary>补装屋檐灯</summary>
        <div className="mt-2 flex flex-wrap gap-1">
          <select
            aria-label="屋檐边"
            value={side}
            onChange={(e) => setSide(Number(e.target.value))}
          >
            {[...sides, '四周'].map((name, i) => (
              <option key={name} value={i}>
                {name}
              </option>
            ))}
          </select>
          <button
            className={button}
            type="button"
            onClick={() =>
              report(() => {
                const scene = useScene.getState()
                if (scene.readOnly) return
                const missing = missingEaves(scene.nodes, sel.levelId, sel.selectedIds, side)
                if (!missing.length)
                  throw new Error('没有需要补灯的屋檐，请检查楼层、屋顶和已有挂点。')
                scene.createNodes(
                  missing.map((node) => ({
                    node: node as unknown as AnyNode,
                    parentId: node.parentId as AnyNodeId,
                  })),
                )
              })
            }
          >
            {roof ? '补齐选中屋顶' : '补齐本层屋顶'}
          </button>
        </div>
      </details>
      <details>
        <summary>洗墙灯 · {host?.name ?? '请选中墙面'}</summary>
        {!state ? (
          host?.type === 'wall' ? (
            <button
              className={button}
              type="button"
              onClick={() => setWash({ reverse: host.backSide === 'exterior' })}
            >
              在选中墙面安装
            </button>
          ) : (
            <p>选中一面墙后可以安装洗墙灯。</p>
          )
        ) : (
          <div className="mt-2 grid grid-cols-2 gap-2">
            <button
              className={button}
              type="button"
              onClick={() => setWash({ enabled: !state.enabled, strength: state.strength || 1 })}
            >
              {state.enabled ? '关闭' : '开启'}
            </button>
            <button
              className={button}
              type="button"
              onClick={() => setWash({ timed: !state.timed })}
            >
              {state.timed ? '随昼夜' : '全天点亮'}
            </button>
            <select
              aria-label="洗墙灯配色"
              value={state.palette}
              onChange={(e) => setWash({ palette: Number(e.target.value) })}
            >
              {['暖白', '红绿', '橙紫', '红蓝', '冰蓝'].map((c, i) => (
                <option key={c} value={i}>
                  {c}
                </option>
              ))}
            </select>
            {(
              [
                ['angle', '开合角度', '°', 5, 150, 1],
                ['distance', '照射距离', '米', 0.2, 20, 0.1],
              ] as const
            ).map(([key, label, unit, min, max, step]) => (
              <label className="col-span-2 flex items-center justify-between gap-2" key={key}>
                {label}
                <span>
                  <input
                    key={state[key]}
                    aria-label={'洗墙灯' + label}
                    type="number"
                    min={min}
                    max={max}
                    step={step}
                    defaultValue={state[key]}
                    className="w-20 rounded bg-secondary px-2 py-1.5"
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') e.currentTarget.blur()
                    }}
                    onBlur={(e) => {
                      const value = e.currentTarget.valueAsNumber
                      if (!Number.isFinite(value) || value < min || value > max) {
                        e.currentTarget.value = String(state[key])
                        return
                      }
                      if (value !== state[key]) setWash({ [key]: value })
                    }}
                  />{' '}
                  {unit}
                </span>
              </label>
            ))}
            <label className="col-span-2">
              强度 {state.strength}×{' '}
              <input
                type="range"
                min={0}
                max={5}
                step={0.1}
                value={state.strength}
                onChange={(e) => setWash({ strength: Number(e.target.value) })}
              />
            </label>
            {host?.type === 'wall' && (
              <button className={button} type="button" onClick={() => setWash(null)}>
                拆除
              </button>
            )}
          </div>
        )}
      </details>
      <details>
        <summary>
          分组调灯 · {building?.name ?? '当前建筑'}（{all.length}）
        </summary>
        <div className="mt-2 space-y-2">
          <select
            aria-label="灯串组"
            value={filter}
            onChange={(e) => setFilter(e.target.value as typeof filter)}
          >
            <option value="all">整栋建筑</option>
            <option value="selection">仅选中灯串</option>
            {[...groups].map(([key, items]) => (
              <option key={key} value={key}>
                {channels[key]}（{items.length}）
              </option>
            ))}
          </select>
          {lights.length > 0 ? (
            <>
              <div className="flex items-center gap-2">
                <span>{lights.length} 条</span>
                {[true, false].map((v) => (
                  <button
                    type="button"
                    key={String(v)}
                    className={button}
                    onClick={() => apply({}, v)}
                  >
                    {v ? '全开' : '全关'}
                  </button>
                ))}
              </div>
              {fence.length > 0 && (
                <select
                  aria-label="围栏灯层"
                  value=""
                  onChange={(e) => {
                    const mode = e.target.value
                    report(() =>
                      updateLights(
                        fence.map((n) => n.id),
                        {},
                        (n) =>
                          mode === 'both' ||
                          (mode === 'drape' && draped(n)) ||
                          (mode === 'straight' && !draped(n)),
                      ),
                    )
                  }}
                >
                  <option disabled value="">
                    切换围栏灯层
                  </option>
                  <option value="both">围栏 · 双层</option>
                  <option value="straight">围栏 · 仅拉直</option>
                  <option value="drape">围栏 · 仅垂挂</option>
                  <option value="off">围栏 · 关闭</option>
                </select>
              )}
              <details>
                <summary>分段开关 · {lights.length}</summary>
                {lights.map((l) => (
                  <label key={l.id} className="flex items-center gap-2 py-1">
                    <input
                      type="checkbox"
                      checked={l.visible}
                      onChange={() => report(() => updateLights([l.id], {}, !l.visible))}
                    />
                    {l.name ?? '灯串'}
                  </label>
                ))}
              </details>
              {(
                [
                  ['brightness', '亮度', 0, 10],
                  ['blinkShare', '闪动占比', 0, 1],
                  ['effectSpeed', '效果速度', 0.05, 10],
                  ['playbackRate', '播放速度', 0.1, 4],
                ] as const
              ).map(([k, label, min, max]) => {
                const value = lights[0]![k] ?? 1
                const mixed = lights.some((l) => (l[k] ?? 1) !== value)
                return (
                  <label className="flex justify-between" key={k}>
                    {label}
                    <input
                      key={filter + String(mixed) + value}
                      className="w-24 rounded bg-secondary px-2"
                      type="number"
                      min={min}
                      max={max}
                      step={0.05}
                      defaultValue={mixed ? '' : value}
                      placeholder="混合值"
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') e.currentTarget.blur()
                      }}
                      onBlur={(e) => {
                        const n = e.target.valueAsNumber
                        if (Number.isFinite(n) && (mixed || n !== value)) apply({ [k]: n })
                      }}
                    />
                  </label>
                )
              })}
              <LightingPresets values={lights} onChange={apply} />
              <select
                value=""
                aria-label="更换灯头"
                onChange={(e) => {
                  const count = lights.filter((l) => l.asset).length
                  if (!count || window.confirm('将替换 ' + count + ' 条灯串的自定义模型，继续吗？'))
                    apply(bulbLook(e.target.value as keyof typeof bulbStyles))
                }}
              >
                <option value="" disabled>
                  更换灯头
                </option>
                {Object.entries(bulbStyles).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </>
          ) : (
            <p>这个范围内没有灯串。</p>
          )}
        </div>
      </details>
    </div>
  )
}

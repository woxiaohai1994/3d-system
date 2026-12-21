import { LightSlider } from './light-slider'
import { ChoiceMenu, Choice } from '@pascal-app/editor/ui/dropdown-menu'
import { type AnyNode, type AnyNodeId, useScene } from '@pascal-app/core'
import { useViewer } from '@pascal-app/viewer'
import { useMemo, useState } from 'react'
import { updateLights } from './commands'
import { selectLights } from './layer-selection'
import { installationGroup, join } from './light-layers'
import { missingEaves, sides } from './eaves'
import { buildingFor, type Channel, channels, groupsFor, linkedGroups } from './groups'
import { isStringLight, type StringLightNode } from './schema'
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
  const [filter, setFilter] = useState<Channel | 'all' | 'selection'>(() =>
    sel.selectedIds.some((id) => isStringLight(nodes[id as AnyNodeId])) ? 'selection' : 'all',
  )
  const [side, setSide] = useState(0)
  const all = [...groups.values()].flat()
  const lights =
    filter === 'all'
      ? all
      : filter === 'selection'
        ? all.filter((l) => sel.selectedIds.includes(l.id as AnyNodeId))
        : (groups.get(filter) ?? [])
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
    <div className="space-y-3 text-xs [&_summary]:cursor-pointer">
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
          <ChoiceMenu aria-label="屋檐边" value={side} onPick={(picked) => setSide(Number(picked))}>
            {[...sides, '四周'].map((name, i) => (
              <Choice key={name} value={i}>
                {name}
              </Choice>
            ))}
          </ChoiceMenu>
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
                const group = installationGroup()
                scene.createNodes(
                  missing.map((node) => ({
                    node: join(node, group) as unknown as AnyNode,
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
            <ChoiceMenu
              aria-label="洗墙灯配色"
              value={state.palette}
              onPick={(picked) => setWash({ palette: Number(picked) })}
            >
              {['暖白', '红绿', '橙紫', '红蓝', '冰蓝'].map((c, i) => (
                <Choice key={c} value={i}>
                  {c}
                </Choice>
              ))}
            </ChoiceMenu>
            {(
              [
                ['angle', '开合角度', '°', 5, 150, 1],
                ['distance', '照射距离', '米', 0.2, 20, 0.1],
              ] as const
            ).map(([key, label, unit, min, max, step]) => (
              <div key={key} className="col-span-2">
                <LightSlider
                  label={label}
                  unit={unit}
                  min={min}
                  max={max}
                  step={step}
                  precision={step === 1 ? 0 : 1}
                  value={state[key]}
                  onChange={() => {}}
                  onCommit={(v) => setWash({ [key]: v })}
                />
              </div>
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
          按安装位置选取 · {building?.name ?? '当前建筑'}（{all.length}）
        </summary>
        <div className="mt-2 space-y-2">
          <ChoiceMenu
            aria-label="灯串组"
            value={filter}
            onPick={(picked) => setFilter(picked as typeof filter)}
          >
            <Choice value="all">整栋建筑</Choice>
            <Choice value="selection">仅选中灯串</Choice>
            {[...groups].map(([key, items]) => (
              <Choice key={key} value={key}>
                {channels[key]}（{items.length}）
              </Choice>
            ))}
          </ChoiceMenu>
          {lights.length > 0 ? (
            <>
              <div className="flex items-center gap-2">
                <span>{lights.length} 条</span>
                {[true, false].map((v) => (
                  <button
                    type="button"
                    key={String(v)}
                    className={button}
                    onClick={() =>
                      report(() =>
                        updateLights(
                          lights.map((l) => l.id),
                          {},
                          v,
                        ),
                      )
                    }
                  >
                    {v ? '全开' : '全关'}
                  </button>
                ))}
              </div>
              {fence.length > 0 && (
                <ChoiceMenu
                  aria-label="围栏灯层"
                  value=""
                  onPick={(picked) => {
                    const mode = picked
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
                  <Choice disabled value="">
                    切换围栏灯层
                  </Choice>
                  <Choice value="both">围栏 · 双层</Choice>
                  <Choice value="straight">围栏 · 仅拉直</Choice>
                  <Choice value="drape">围栏 · 仅垂挂</Choice>
                  <Choice value="off">围栏 · 关闭</Choice>
                </ChoiceMenu>
              )}
              <button
                className={button + ' w-full'}
                type="button"
                onClick={() => selectLights(lights)}
              >
                在图层中调整
              </button>
            </>
          ) : (
            <p>这个范围内没有灯串。</p>
          )}
        </div>
      </details>
    </div>
  )
}

'use client'
import { Choice, ChoiceMenu } from '@pascal-app/editor/ui/dropdown-menu'
import { type AnyNodeId, useScene } from '@pascal-app/core'
import type { RoofSegmentNode } from '@pascal-app/core/schema'
import { useEditor, useViewer } from '@pascal-app/editor'
import { useMemo, useState } from 'react'
import { type Nodes, oakAsset, oakKeys } from '@/lib/backlot/build'
import { type Entry, festivals, seasons, tag } from '@/lib/backlot/catalog'
import { editBuilding, members, variant } from '@/lib/backlot/edit'
import { roomsFor } from '@/lib/backlot/rooms'
import { useVisit } from './room-visit'

const finishes: [string, string][] = [
  ['preset-softwhite', '暖白'],
  ['preset-sage', '鼠尾草绿'],
  ['flooring-rusticbrick', '红砖'],
  ['wood-woodplank19', '木板'],
  ['preset-charcoal', '炭灰'],
]

export function AssetShelf() {
  const { look } = useVisit()
  const [key, setKey] = useState<(typeof oakKeys)[number]>('pavilion')
  const names = useMemo(() => oakKeys.map((k) => [k, oakAsset(k).name] as const), [])
  const asset = useMemo(() => oakAsset(key), [key])
  return (
    <section>
      <h3>
        橡树庄园资产 <small>{names.length} 组</small>
      </h3>
      <ChoiceMenu
        className="w-full"
        aria-label="可复用模型"
        value={key}
        onPick={(pickedValue) => setKey(pickedValue as typeof key)}
      >
        {names.map(([k, name]) => (
          <Choice value={k} key={k}>
            {name}
          </Choice>
        ))}
      </ChoiceMenu>
      <div className="flex items-center justify-between">
        <small>{asset.dimensions.map((x) => x.toFixed(1)).join(' × ')} m</small>
        <button
          type="button"
          onClick={() => {
            look(null)
            const editor = useEditor.getState()
            editor.setPhase('furnish')
            useViewer.getState().setSelection({ selectedIds: [], zoneId: null })
            editor.setSelectedItem(asset)
            editor.setTool('item')
            editor.setMode('build')
          }}
        >
          放置模型
        </button>
      </div>
    </section>
  )
}

export function AssemblyProperties({ buildingId }: { buildingId: string }) {
  const nodes = useScene((s) => s.nodes) as unknown as Nodes
  const readOnly = useScene((s) => s.readOnly)
  const building = nodes[buildingId]
  const local = useMemo(() => members(nodes, buildingId), [nodes, buildingId])
  const state = variant(building)
  const rooms = useMemo(() => roomsFor(local, state), [local, state])
  const { visit, look, save } = useVisit()
  if (!building) return null
  const edit = (patch: Parameters<typeof editBuilding>[2]) => {
    if (readOnly) return
    useScene
      .getState()
      .updateNodes(
        editBuilding(nodes, building, patch).map(({ id, data }) => ({ id: id as AnyNodeId, data })),
      )
  }
  const pitch = (
    local.find((n) => n.type === 'roof-segment' && tag(n)?.role === 'main') as
      | RoofSegmentNode
      | undefined
  )?.pitch
  return (
    <details>
      <summary>
        {building.name || '当前建筑'} · {state ? '外观与' : ''}室内浏览
      </summary>
      <div className="my-2 space-y-2">
        {state && (
          <fieldset disabled={readOnly} className="grid grid-cols-2 gap-1">
            <ChoiceMenu
              aria-label="节日装饰"
              value={state.festival}
              onPick={(pickedValue) => edit({ festival: +pickedValue })}
            >
              {festivals.map((name, i) => (
                <Choice key={name} value={i}>
                  {name}
                </Choice>
              ))}
            </ChoiceMenu>
            <ChoiceMenu
              aria-label="植被季节"
              value={state.season}
              onPick={(pickedValue) => edit({ season: +pickedValue })}
            >
              {seasons.map((name, i) => (
                <Choice key={name} value={i}>
                  植被 · {name}
                </Choice>
              ))}
            </ChoiceMenu>
            <ChoiceMenu
              aria-label="车库屋顶"
              value={state.shape}
              onPick={(pickedValue) => edit({ shape: pickedValue === 'hip' ? 'hip' : 'gable' })}
            >
              <Choice value="gable">车库双坡顶</Choice>
              <Choice value="hip">车库四坡顶</Choice>
            </ChoiceMenu>
            {state.kind === 'street' && (
              <>
                <ChoiceMenu
                  aria-label="屋瓦材质"
                  value={state.roofFinish ?? 'roof-classicshingles'}
                  onPick={(pickedValue) => edit({ roofFinish: pickedValue })}
                >
                  <Choice value="roof-classicshingles">屋面 · 经典瓦</Choice>
                  <Choice value="roof-weatheredshingles">屋面 · 风化瓦</Choice>
                  <Choice value="preset-charcoal">屋面 · 炭灰</Choice>
                  <Choice value="roof-claytiles">屋面 · 陶瓦</Choice>
                </ChoiceMenu>
                <div className="contents">
                  <ChoiceMenu
                    aria-label="外墙材质"
                    value={state.paint}
                    onPick={(pickedValue) => edit({ paint: pickedValue })}
                  >
                    {finishes.map(([k, v]) => (
                      <Choice key={k} value={k}>
                        {v}
                      </Choice>
                    ))}
                  </ChoiceMenu>
                  {pitch !== undefined && (
                    <ChoiceMenu
                      aria-label="主屋顶坡度"
                      value={pitch}
                      onPick={(pickedValue) => edit({ pitch: Number(pickedValue) })}
                    >
                      {[...new Set([18, 21, 26, 32, 38, 42, 48, pitch])]
                        .sort((a, b) => a - b)
                        .map((v) => (
                          <Choice key={v} value={v}>
                            坡度 {v}°
                          </Choice>
                        ))}
                    </ChoiceMenu>
                  )}
                </div>
              </>
            )}
          </fieldset>
        )}
        {rooms.length > 0 && (
          <ChoiceMenu
            aria-label="室内浏览"
            className="w-full"
            value={visit ? rooms.findIndex((r) => r.name === visit.room.name) : -1}
            onPick={(pickedValue) => {
              const room = rooms[+pickedValue]
              look(room ? { room } : null)
            }}
          >
            <Choice value={-1}>选择房间进入</Choice>
            {rooms.map((room, i) => (
              <Choice key={room.level.id + i} value={i}>
                {room.name}
              </Choice>
            ))}
          </ChoiceMenu>
        )}
        {visit && (
          <button type="button" onClick={() => look(null)}>
            退出室内 · Esc
          </button>
        )}
        <button type="button" onClick={save}>
          保存当前视角 PNG
        </button>
      </div>
    </details>
  )
}

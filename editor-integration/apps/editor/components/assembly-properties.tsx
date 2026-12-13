'use client'
import { type AnyNodeId, useScene } from '@pascal-app/core'
import type { RoofSegmentNode } from '@pascal-app/core/schema'
import { useEditor, useViewer } from '@pascal-app/editor'
import { useMemo, useState } from 'react'
import { type Nodes, oakAsset, oakKeys } from '@/lib/backlot/build'
import { type Entry, festivals, seasons, tag } from '@/lib/backlot/catalog'
import { editBuilding, members, variant } from '@/lib/backlot/edit'
import { roomsFor } from '@/lib/backlot/rooms'
import { useVisit } from './room-visit'

const finishes = [
  ['preset-softwhite', '暖白'],
  ['preset-sage', '鼠尾草绿'],
  ['flooring-rusticbrick', '红砖'],
  ['wood-woodplank19', '木板'],
  ['preset-charcoal', '炭灰'],
]

export function AssetShelf() {
  const { look } = useVisit()
  const [key, setKey] = useState<(typeof oakKeys)[number]>('pavilion')
  const names = useMemo(() => oakKeys.map((k) => [k, oakAsset(k).name]), [])
  const asset = useMemo(() => oakAsset(key), [key])
  return (
    <section>
      <h3>
        橡树庄园资产 <small>{names.length} 组</small>
      </h3>
      <select
        className="w-full"
        aria-label="可复用模型"
        value={key}
        onChange={(e) => setKey(e.target.value as typeof key)}
      >
        {names.map(([k, name]) => (
          <option value={k} key={k}>
            {name}
          </option>
        ))}
      </select>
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
            <select
              aria-label="节日装饰"
              value={state.festival}
              onChange={(e) => edit({ festival: +e.target.value })}
            >
              {festivals.map((name, i) => (
                <option key={name} value={i}>
                  {name}
                </option>
              ))}
            </select>
            <select
              aria-label="植被季节"
              value={state.season}
              onChange={(e) => edit({ season: +e.target.value })}
            >
              {seasons.map((name, i) => (
                <option key={name} value={i}>
                  植被 · {name}
                </option>
              ))}
            </select>
            <select
              aria-label="车库屋顶"
              value={state.shape}
              onChange={(e) => edit({ shape: e.target.value === 'hip' ? 'hip' : 'gable' })}
            >
              <option value="gable">车库双坡顶</option>
              <option value="hip">车库四坡顶</option>
            </select>
            {state.kind === 'street' && (
              <>
                <select
                  aria-label="屋瓦材质"
                  value={state.roofFinish ?? 'roof-classicshingles'}
                  onChange={(e) => edit({ roofFinish: e.target.value })}
                >
                  <option value="roof-classicshingles">屋面 · 经典瓦</option>
                  <option value="roof-weatheredshingles">屋面 · 风化瓦</option>
                  <option value="preset-charcoal">屋面 · 炭灰</option>
                  <option value="roof-claytiles">屋面 · 陶瓦</option>
                </select>
                <div className="contents">
                  <select
                    aria-label="外墙材质"
                    value={state.paint}
                    onChange={(e) => edit({ paint: e.target.value })}
                  >
                    {finishes.map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                  {pitch !== undefined && (
                    <select
                      aria-label="主屋顶坡度"
                      value={pitch}
                      onChange={(e) => edit({ pitch: Number(e.target.value) })}
                    >
                      {[...new Set([18, 21, 26, 32, 38, 42, 48, pitch])]
                        .sort((a, b) => a - b)
                        .map((v) => (
                          <option key={v} value={v}>
                            坡度 {v}°
                          </option>
                        ))}
                    </select>
                  )}
                </div>
              </>
            )}
          </fieldset>
        )}
        {rooms.length > 0 && (
          <select
            aria-label="室内浏览"
            className="w-full"
            value={visit ? rooms.findIndex((r) => r.name === visit.room.name) : -1}
            onChange={(e) => {
              const room = rooms[+e.target.value]
              look(room ? { room } : null)
            }}
          >
            <option value={-1}>选择房间进入</option>
            {rooms.map((room, i) => (
              <option key={room.level.id + i} value={i}>
                {room.name}
              </option>
            ))}
          </select>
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

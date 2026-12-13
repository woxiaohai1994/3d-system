'use client'

import { useMemo, useRef, useState, useEffect } from 'react'
import { type AnyNodeId, generateId, useScene } from '@pascal-app/core'
import { useViewer } from '@pascal-app/viewer'
import { getAIAdapter } from '@pascal-app/editor/ai/host'
import { useRouter } from 'next/navigation'
import { buildPlanChanges, newPlanScene, type Alignment } from '../lib/ai-reference/plan-import'
import { referencePlan, type ReferencePlan } from '../lib/ai-reference/reference-image'

type Props = {
  models: { value: string; label: string; description: string }[]
  selected: string
  disabled: boolean
}
const modes = ['只分析', '补充当前楼层', '新建独立场景'] as const
const field = 'rounded border bg-background px-2 py-1'
async function readImage(file: File) {
  if (
    !['image/png', 'image/jpeg', 'image/webp'].includes(file.type) ||
    file.size > 16 * 1024 * 1024
  )
    throw Error('请选择 16 MB 以内的 PNG、JPEG 或 WebP 图片')
  const bitmap = await createImageBitmap(file)
  try {
    const scale = Math.min(1, 1800 / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(bitmap.width * scale))
    canvas.height = Math.max(1, Math.round(bitmap.height * scale))
    const ctx = canvas.getContext('2d')
    if (!ctx) throw Error('无法读取图片')
    ctx.fillStyle = 'white'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    return canvas.toDataURL('image/jpeg', 0.88)
  } finally {
    bitmap.close()
  }
}
export function FloorPlanImport({ models, selected, disabled }: Props) {
  const router = useRouter(),
    ref = useRef<HTMLDivElement>(null),
    fileInput = useRef<HTMLInputElement>(null)
  const [image, setImage] = useState(''),
    [model, setModel] = useState(''),
    [mode, setMode] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [plan, setPlan] = useState<ReferencePlan | null>(null)
  const [a, setAlignment] = useState<Alignment>({ x: 0, z: 0, degrees: 0, scale: 1 })
  const [notice, setNotice] = useState('')
  const level = useViewer((s) => s.selection.levelId),
    nodes = useScene((s) => s.nodes)
  const job = useRef<AbortController | null>(null),
    generation = useRef(0)
  useEffect(
    () => () => {
      generation.current++
      job.current?.abort()
    },
    [],
  )
  async function choose(file: File) {
    if (disabled || busy) return
    const current = ++generation.current
    try {
      const data = await readImage(file)
      if (current !== generation.current) return
      setImage(data)
      setError('')
      setPlan(null)

      setMode('')
      setNotice('')
      setAlignment({ x: 0, z: 0, degrees: 0, scale: 1 })
    } catch (e) {
      if (current === generation.current) setError((e as Error).message)
    }
  }
  useEffect(() => {
    const panel = ref.current?.closest('section')
    const paste = (event: ClipboardEvent) => {
      const file = Array.from(event.clipboardData?.files ?? []).find((f) =>
        f.type.startsWith('image/'),
      )
      if (file) {
        event.preventDefault()
        void choose(file)
      }
    }
    panel?.addEventListener('paste', paste)
    return () => panel?.removeEventListener('paste', paste)
  }, [disabled, busy])
  const preview = useMemo(
    () =>
      plan && level && a.scale > 0
        ? buildPlanChanges(plan, level, mode === modes[1] ? Object.values(nodes) : [], a)
        : null,
    [plan, level, a, mode, nodes],
  )
  async function analyze() {
    setBusy(true)
    setError('')

    setPlan(null)
    setMode('')
    const controller = new AbortController()
    job.current = controller
    try {
      const [profileId, modelId] = JSON.parse(model || selected)
      const r = await fetch('/api/ai/reference', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          profileId,
          model: modelId,
          kind: 'plan',
          data: image.split(',')[1],
        }),
        signal: controller.signal,
      })
      const v = await r.json()
      if (!r.ok) throw Error(v.error ?? '识别失败')
      setPlan(referencePlan.parse(v))
    } catch (e) {
      if (!controller.signal.aborted) setError((e as Error).message)
    } finally {
      if (!controller.signal.aborted) setBusy(false)
    }
  }
  async function apply() {
    if (!preview || !plan || busy) return
    setBusy(true)
    setError('')
    try {
      if (mode === modes[2]) {
        const r = await fetch('/api/scenes', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(newPlanScene(plan, a)),
        })
        if (!r.ok) throw Error('新场景未保存，请重试')
        router.push('/scene/' + (await r.json()).id)
      } else if (mode === modes[1] && preview.additions.length) {
        if (nodes !== useScene.getState().nodes || level !== useViewer.getState().selection.levelId)
          throw Error('场景已变化，请核对更新的预览')
        const adapter = getAIAdapter(),
          read = adapter.read()
        const prepared = adapter.prepare({
          ...read,
          requestId: generateId('reference'),
          operations: preview.additions.map((node) => ({
            op: 'create',
            node,
            parentId: node.parentId as AnyNodeId,
          })),
        })
        adapter.commit(prepared)
        setNotice(
          '已补充 ' +
            preview.additions.length +
            ' 个节点' +
            (plan.scale === 'estimated' ? '（原图尺寸为估算）' : ''),
        )
        setImage('')
        setPlan(null)
      }
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const pts = preview?.lines.flatMap((l) => [l.start, l.end]) ?? []
  const xs = pts.map((p) => p[0]),
    zs = pts.map((p) => p[1])
  return (
    <div ref={ref} className="px-3 text-xs">
      <input
        aria-label="选择参考图片"
        type="file"
        ref={fileInput}
        hidden
        accept="image/png,image/jpeg,image/webp"
        onChange={(e) => {
          const f = e.target.files?.[0]
          if (f) void choose(f)
          e.target.value = ''
        }}
      />
      <button
        type="button"
        disabled={disabled || busy}
        className={field}
        onClick={() => fileInput.current?.click()}
      >
        导入户型图
      </button>
      {image && (
        <fieldset
          disabled={busy || disabled}
          className="my-1 max-h-72 space-y-2 overflow-auto rounded border p-2"
        >
          <div className="flex gap-2">
            <img src={image} width="56" height="48" alt="所选参考图" />
            <button
              type="button"
              onClick={() => {
                setImage('')
                setPlan(null)
              }}
            >
              移除
            </button>
          </div>
          <label>
            读图模型{' '}
            <select value={model || selected} onChange={(e) => setModel(e.target.value)}>
              {models.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label} · {m.description}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            className={field}
            disabled={!models.length}
            onClick={() => void analyze()}
          >
            {busy ? '处理中…' : '识别图片'}
          </button>
          {!models.length && <p>请先配置可读取图片的模型。</p>}
          {plan && (
            <>
              <p>
                {plan.walls.length} 段墙 · {plan.rooms.map((r) => r.name).join('、')} ·{' '}
                {plan.openings.length} 处门窗 ·{' '}
                {plan.scale === 'estimated' ? '尺寸为估算' : '根据图上尺寸'}
              </p>
              <label>
                这张户型图要怎么用？{' '}
                <select value={mode} onChange={(e) => setMode(e.target.value)}>
                  <option value="">请选择</option>
                  {modes.map((m) => (
                    <option key={m}>{m}</option>
                  ))}
                </select>
              </label>
              {preview && (
                <svg
                  aria-label="户型差异预览"
                  viewBox={[
                    Math.min(...xs) - 1,
                    Math.min(...zs) - 1,
                    Math.max(...xs) - Math.min(...xs) + 2,
                    Math.max(...zs) - Math.min(...zs) + 2,
                  ].join(' ')}
                  className="h-28 w-full bg-muted"
                >
                  {preview.regions.map((r, i) => (
                    <polygon
                      key={i}
                      points={r.polygon.map((p) => p.join(',')).join(' ')}
                      fill={r.matched ? '#778899' : '#098765'}
                      fillOpacity=".16"
                    >
                      <title>{r.name}</title>
                    </polygon>
                  ))}
                  {preview.lines.map((l, i) => (
                    <line
                      key={i}
                      x1={l.start[0]}
                      y1={l.start[1]}
                      x2={l.end[0]}
                      y2={l.end[1]}
                      stroke={l.conflict ? '#b25c20' : l.matched ? 'gray' : '#098765'}
                      strokeWidth=".12"
                    />
                  ))}
                  {preview.openings.map((o, i) => (
                    <circle
                      key={i}
                      cx={o.position[0]}
                      cy={o.position[1]}
                      r=".16"
                      fill={o.skipped ? '#b25c20' : o.kind === 'door' ? '#704da0' : '#258dc4'}
                    >
                      <title>
                        {o.kind === 'door' ? '门' : '窗'}
                        {o.skipped ? '（跳过）' : ''}
                      </title>
                    </circle>
                  ))}
                </svg>
              )}
              {preview && <p>绿色为新增，灰色为已有，橙色为冲突。紫点为门，蓝点为窗。</p>}
              {mode && mode !== modes[0] && preview && (
                <>
                  <div className="flex flex-wrap gap-1">
                    {(['x', 'z', 'degrees'] as const).map((k) => (
                      <label key={k}>
                        {k === 'degrees' ? '方向°' : k + ' 米'}{' '}
                        <input
                          type="number"
                          className="w-14"
                          value={a[k]}
                          onChange={(e) => setAlignment({ ...a, [k]: Number(e.target.value) })}
                        />
                      </label>
                    ))}
                    <label>
                      第 1 段墙长（米）{' '}
                      <input
                        type="number"
                        min=".01"
                        step=".01"
                        className="w-20"
                        value={
                          +(
                            Math.hypot(
                              plan.walls[0]!.end[0] - plan.walls[0]!.start[0],
                              plan.walls[0]!.end[1] - plan.walls[0]!.start[1],
                            ) * a.scale
                          ).toFixed(3)
                        }
                        onChange={(e) => {
                          const length = Number(e.target.value)
                          if (length > 0)
                            setAlignment({
                              ...a,
                              scale:
                                length /
                                Math.hypot(
                                  plan.walls[0]!.end[0] - plan.walls[0]!.start[0],
                                  plan.walls[0]!.end[1] - plan.walls[0]!.start[1],
                                ),
                            })
                        }}
                      />
                    </label>
                  </div>
                  <p>
                    已有墙 {preview.lines.filter((l) => l.matched).length} · 重叠墙待核对{' '}
                    {preview.conflictingWalls} · 新增 {preview.additions.length} 个节点 ·
                    跳过冲突门窗 {preview.skipped}
                  </p>
                  <button
                    type="button"
                    disabled={!preview.additions.length}
                    className={field}
                    onClick={() => void apply()}
                  >
                    确认{mode}
                  </button>
                </>
              )}
            </>
          )}
        </fieldset>
      )}
      {(error || notice) && <p role="status">{error || notice}</p>}
    </div>
  )
}

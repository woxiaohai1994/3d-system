'use client'
import { Choice, ChoiceMenu } from '@pascal-app/editor/ui/dropdown-menu'
import type { BuildingNode } from '@pascal-app/core/schema'
import { useState } from 'react'
import type { Assembly } from '@/lib/assemblies'
import { arrangement, fields, loadAtlas, parts, scenes } from '@/lib/backlot/atlas'
import { type Area, installedPart } from '@/lib/backlot/atlas-area'

const labels = { home: '住宅', front: '前院', back: '后院', street: '街景', inside: '室内' }
const groups: Record<string, string> = {
  H: '住宅',
  N: '九款重制住宅',
  D: '屋檐与阳台',
  G: '前院与树木',
  B: '后院',
  I: '室内',
  W: '围墙与花门',
  F: '节日与灯饰',
  R: '街景',
}
const choices: Record<string, string> = parts.home
const initial = scenes.find((s) => s.id === 'H02')!
export default function AtlasPicker({
  onLoad,
}: {
  onLoad: (request: () => Promise<Assembly>, name: string) => void
}) {
  const [preset, setPreset] = useState(initial.id)
  const [picked, select] = useState(() => arrangement(initial.parts))
  const [theme, setTheme] = useState(initial.id)
  const [preview, show] = useState<keyof typeof labels>('home')
  const current = scenes.find((s) => s.id === preset)
  const visible = !picked[preview] ? 'home' : preview
  const code = picked[visible]
  const names: Record<string, string> = visible === 'home' ? choices : parts[visible]
  const name = current?.name ?? choices[picked.home]!
  return (
    <details className="rounded-lg border border-border p-2">
      <summary className="cursor-pointer font-medium">住宅与庭院搭配</summary>
      <div className="mt-2 grid min-w-0 grid-cols-1 gap-2">
        <label className="flex items-center gap-2">
          <span className="shrink-0">场景</span>
          <ChoiceMenu
            className="min-w-0 flex-1"
            aria-label="场景主题"
            value={preset}
            onPick={(pickedValue) => {
              const next = scenes.find((s) => s.id === pickedValue)
              if (!next) return
              setPreset(next.id)
              setTheme(next.id)
              select(arrangement(next.parts))
              const prefix = next.id[0]
              show(
                prefix === 'I' || next.id === 'F11'
                  ? 'inside'
                  : prefix === 'B'
                    ? 'back'
                    : prefix === 'G' || prefix === 'W'
                      ? 'front'
                      : prefix === 'R'
                        ? 'street'
                        : 'home',
              )
            }}
          >
            <Choice value="" disabled>
              自由搭配
            </Choice>
            {Object.entries(groups).flatMap(([group, text]) =>
              scenes
                .filter((s) => s.id[0] === group)
                .map((s) => (
                  <Choice key={s.id} value={s.id} section={text}>
                    {s.id} · {s.name}
                  </Choice>
                )),
            )}
          </ChoiceMenu>
        </label>
        <figure className="relative m-0 overflow-hidden rounded-md bg-black">
          <img
            className="aspect-[5/3] w-full object-cover"
            loading="lazy"
            alt={names[code]}
            src={`/backlot/atlas/${code}.jpg`}
          />
          <figcaption className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 to-transparent px-2 pt-5 pb-1 text-xs text-white">
            {labels[visible]}预览 · {names[code]}
          </figcaption>
        </figure>
        {fields.map((field) => (
          <label key={field} className="flex items-center gap-2">
            <span className="shrink-0">{labels[field]}</span>
            <ChoiceMenu
              className="min-w-0 flex-1"
              aria-label={`搭配${labels[field]}`}
              value={picked[field]}
              onFocus={() => show(field)}
              onPick={(pickedValue) => {
                setPreset('')
                show(field)
                select({ ...picked, [field]: pickedValue })
              }}
            >
              {field !== 'home' && <Choice value="">无</Choice>}
              {Object.entries(parts[field]).map(([key, value]) => (
                <Choice key={key} value={key}>
                  {key} · {value}
                </Choice>
              ))}
            </ChoiceMenu>
          </label>
        ))}
        <button
          type="button"
          className="rounded-md bg-primary px-2 py-2 text-primary-foreground"
          onClick={() => onLoad(() => loadAtlas(picked, name, theme), name)}
        >
          预览放置
        </button>
      </div>
    </details>
  )
}

export function AreaPicker({
  building,
  onChange,
}: {
  building: BuildingNode
  onChange: (area: Area, from: string, to: string) => void
}) {
  const [area, setArea] = useState<Area>('front')
  const [choice, setChoice] = useState<string | null>(null)
  const current = installedPart(building, area)
  const names: Record<string, string> = parts[area]
  const next = choice ?? current
  if (!installedPart(building, 'home')) return null
  return (
    <details className="min-w-0 rounded-lg border border-border p-2">
      <summary className="font-medium">更换当前住宅的配套</summary>
      <div className="mt-2 grid min-w-0 grid-cols-1 gap-2">
        <div className="grid grid-cols-4 gap-1">
          {(['front', 'back', 'street', 'inside'] as const).map((k) => (
            <button
              type="button"
              key={k}
              aria-pressed={area === k}
              className="aria-pressed:bg-primary aria-pressed:text-primary-foreground"
              onClick={() => {
                setArea(k)
                setChoice(null)
              }}
            >
              {labels[k]}
            </button>
          ))}
        </div>
        <ChoiceMenu
          aria-label="更换配套"
          value={next}
          onPick={(pickedValue) => setChoice(pickedValue)}
        >
          <Choice value="">无</Choice>
          {Object.entries(names).map(([k, v]) => (
            <Choice key={k} value={k}>
              {v}
            </Choice>
          ))}
        </ChoiceMenu>
        {next && (
          <img
            loading="lazy"
            className="aspect-[5/3] w-full rounded-md object-cover"
            alt={names[next]}
            src={`/backlot/atlas/${next}.jpg`}
          />
        )}
        <button
          type="button"
          disabled={next === current}
          className="bg-primary text-primary-foreground"
          onClick={() => onChange(area, current, next)}
        >
          {next ? (current ? '替换' : '添加') : '移除'}
          {labels[area]}
        </button>
      </div>
    </details>
  )
}

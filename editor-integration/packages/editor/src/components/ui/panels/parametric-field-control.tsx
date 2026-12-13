'use client'

import {
  type AnyNode,
  type AnyNodeId,
  nodeRegistry,
  type ParamField,
  useScene,
} from '@pascal-app/core'
import { useI18n } from '../../../i18n'
import { previewField } from '../../../lib/component-preview'
import { ComponentStyleCard } from '../controls/component-thumbnail'
import { RotationAngleControl } from '../controls/rotation-angle-control'
import { SegmentedControl } from '../controls/segmented-control'
import { SliderControl } from '../controls/slider-control'
import { ToggleControl } from '../controls/toggle-control'
import { precisionForStep, prettifyEnumValue, prettifyKey } from './parametric-field-utils'

interface ParametricFieldControlProps {
  nodeId?: AnyNodeId
  field: ParamField<AnyNode>
  value: unknown
  mixed?: boolean
  onChange: (patch: Partial<AnyNode>) => void
  onCommit?: (patch: Partial<AnyNode>) => void
}

export function ParametricFieldControl({
  field,
  nodeId,
  value,
  mixed = false,
  onChange,
  onCommit,
}: ParametricFieldControlProps) {
  const { t, label } = useI18n()
  const key = String(field.key)
  const kind = useScene((s) => (nodeId ? s.nodes[nodeId]?.type : undefined))
  const visual = field.kind === 'enum' && kind && previewField(nodeRegistry.get(kind), key)
  const params = useScene((s) => {
    if (!visual || !nodeId || !kind) return ''
    const node = s.nodes[nodeId]
    if (!node) return ''
    // Dependent choices (e.g. fence post caps) need the active parent style.
    const def = nodeRegistry.get(kind)
    const rest: Record<string, string> = {}
    for (const group of def?.parametrics?.groups ?? [])
      for (const f of group.fields) {
        if (f.kind !== 'enum' || f.key === key || !previewField(def, String(f.key))) continue
        const v = (node as Record<string, unknown>)[String(f.key)]
        if (typeof v === 'string') rest[String(f.key)] = v
      }
    return JSON.stringify(rest)
  })

  if (key === 'rotation' && (field.kind === 'number' || field.kind === 'vec3')) {
    const axes = field.kind === 'vec3' ? [0, 1, 2] : [1]
    return (
      <>
        {axes.map((axis) => {
          const radians = Array.isArray(value) ? Number(value[axis] ?? 0) : Number(value ?? 0)
          const patch = (degrees: number): Partial<AnyNode> => {
            if (field.kind === 'number')
              return { [key]: (degrees * Math.PI) / 180 } as Partial<AnyNode>
            const next = Array.isArray(value) ? [...value] : [0, 0, 0]
            next[axis] = (degrees * Math.PI) / 180
            return { [key]: next } as Partial<AnyNode>
          }
          return (
            <RotationAngleControl
              key={axis}
              label={`${t('Rotation')} ${['X', 'Y', 'Z'][axis]}`}
              value={(radians * 180) / Math.PI}
              onChange={(next) => onChange(patch(next))}
              onCommit={onCommit ? (next) => onCommit(patch(next)) : undefined}
              restoreOnCommit={!onCommit}
            />
          )
        })}
      </>
    )
  }

  switch (field.kind) {
    case 'number': {
      const num = typeof value === 'number' ? value : 0
      const step = field.step ?? 0.01
      const precision = precisionForStep(step)
      return (
        <SliderControl
          label={label(prettifyKey(key))}
          max={field.max}
          min={field.min}
          mixed={mixed}
          onChange={(next) => onChange({ [key]: next } as Partial<AnyNode>)}
          onCommit={onCommit ? (next) => onCommit({ [key]: next } as Partial<AnyNode>) : undefined}
          precision={precision}
          restoreOnCommit={!onCommit}
          step={step}
          unit={field.unit ?? ''}
          value={num}
        />
      )
    }

    case 'boolean': {
      const checked = !mixed && value === true
      return (
        <ToggleControl
          checked={checked}
          label={label(prettifyKey(key))}
          mixed={mixed}
          onChange={(next) => {
            const patch = { [key]: next } as Partial<AnyNode>
            onChange(patch)
            onCommit?.(patch)
          }}
        />
      )
    }

    case 'enum': {
      const str = typeof value === 'string' ? value : (field.options[0] ?? '')
      const apply = (next: string) => {
        const patch = { [key]: next } as Partial<AnyNode>
        onChange(patch)
        onCommit?.(patch)
      }
      if (kind && visual) {
        const settings = JSON.parse(params || '{}')
        return (
          <div className="space-y-1 px-1 py-1">
            {field.display !== 'segmented' && key !== 'style' && (
              <div className="text-xs text-foreground/80">
                {label(field.label ?? prettifyKey(key))}
              </div>
            )}
            <div className="grid grid-cols-3 gap-1.5">
              {field.options.map((opt) => (
                <ComponentStyleCard
                  key={opt}
                  name={label(prettifyEnumValue(opt))}
                  preview={{ ...settings, type: kind, [key]: opt }}
                  selected={!mixed && str === opt}
                  onClick={() => apply(opt)}
                />
              ))}
            </div>
          </div>
        )
      }
      if (field.display === 'segmented') {
        return (
          <SegmentedControl
            mixed={mixed}
            onChange={apply}
            options={field.options.map((opt) => ({
              label: label(prettifyEnumValue(opt)),
              value: opt,
            }))}
            value={str}
          />
        )
      }
      return (
        <div className="flex items-center justify-between px-3 py-2">
          <span className="text-foreground/80 text-xs">{label(prettifyKey(key))}</span>
          <select
            className="rounded-md border border-border/50 bg-[#2C2C2E] px-2 py-1 text-foreground text-xs focus:outline-none focus:ring-1 focus:ring-foreground/30"
            onChange={(e) => apply(e.target.value)}
            value={mixed ? '' : str}
          >
            {mixed && (
              <option disabled value="">
                {t('Mixed')}
              </option>
            )}
            {field.options.map((opt) => (
              <option key={opt} value={opt}>
                {label(prettifyEnumValue(opt))}
              </option>
            ))}
          </select>
        </div>
      )
    }

    case 'color': {
      const str = typeof value === 'string' ? value : '#888888'
      const apply = (next: string) => {
        const patch = { [key]: next } as Partial<AnyNode>
        onChange(patch)
        onCommit?.(patch)
      }
      return (
        <div className="flex items-center justify-between px-3 py-2">
          <span className="text-foreground/80 text-xs">{label(prettifyKey(key))}</span>
          <div className="flex items-center gap-2">
            <input
              className="h-6 w-8 cursor-pointer rounded border border-border/50 bg-transparent"
              onChange={(e) => apply(e.target.value)}
              type="color"
              value={str}
            />
            <input
              className="w-20 rounded-md border border-border/50 bg-[#2C2C2E] px-2 py-1 text-foreground text-xs focus:outline-none focus:ring-1 focus:ring-foreground/30"
              onChange={(e) => apply(e.target.value)}
              type="text"
              value={mixed ? t('Mixed') : str}
            />
          </div>
        </div>
      )
    }

    case 'vec3': {
      const v =
        Array.isArray(value) && value.length >= 3
          ? (value as [number, number, number])
          : ([0, 0, 0] as [number, number, number])
      const axes: Array<{ label: string; index: 0 | 1 | 2 }> = [
        { label: 'X', index: 0 },
        { label: 'Y', index: 1 },
        { label: 'Z', index: 2 },
      ]
      return (
        <>
          {axes.map(({ label, index }) => {
            const axisValue = v[index] ?? 0
            const apply = (next: number): Partial<AnyNode> => {
              const updated = [...v] as [number, number, number]
              updated[index] = next
              return { [key]: updated } as Partial<AnyNode>
            }
            return (
              <SliderControl
                key={`${key}-${label}`}
                label={label}
                mixed={mixed}
                onChange={(next) => onChange(apply(next))}
                onCommit={onCommit ? (next) => onCommit(apply(next)) : undefined}
                precision={2}
                restoreOnCommit={!onCommit}
                step={0.05}
                unit="m"
                value={axisValue}
              />
            )
          })}
        </>
      )
    }

    default:
      return null
  }
}

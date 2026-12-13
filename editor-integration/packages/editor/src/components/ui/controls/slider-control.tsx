'use client'

import { useScene } from '@pascal-app/core'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useI18n } from '../../../i18n'
import { lingoUnitSpec, measurementHint, parseMeasurement } from '../../../lib/measurement-parser'
import { useLinearDisplay } from '../../../lib/use-linear-display'
import { isRotationLabel } from '../../../lib/inspector-rotation'
import { RotationAngleControl } from './rotation-angle-control'
import { cn } from '../../../lib/utils'

interface SliderControlProps {
  label: React.ReactNode
  value: number
  onChange: (value: number) => void
  onCommit?: (value: number) => void
  min?: number
  max?: number
  precision?: number
  step?: number
  className?: string
  unit?: string
  restoreOnCommit?: boolean
  mixed?: boolean
  scrubRow?: boolean
}

function stepPrecision(s: number): number {
  if (s <= 0) return 0
  return Math.max(0, Math.ceil(-Math.log10(s)))
}

function getStepMultiplier(modifiers: {
  shiftKey?: boolean
  metaKey?: boolean
  ctrlKey?: boolean
  altKey?: boolean
}): number {
  if (modifiers.shiftKey) return 10
  if (modifiers.metaKey || modifiers.ctrlKey || modifiers.altKey) return 0.1
  return 1
}

function getAdjustedStep(
  baseStep: number,
  modifiers: {
    shiftKey?: boolean
    metaKey?: boolean
    ctrlKey?: boolean
    altKey?: boolean
  },
): number {
  return baseStep * getStepMultiplier(modifiers)
}

export function SliderControl(props: SliderControlProps) {
  if (props.unit === '°' && isRotationLabel(props.label)) return <RotationAngleControl {...props} />
  return <NumericSliderControl {...props} />
}

function NumericSliderControl({
  label,
  value,
  onChange,
  onCommit,
  min = Number.NEGATIVE_INFINITY,
  max = Number.POSITIVE_INFINITY,
  precision: storedPrecision = 0,
  step: storedStep = 1,
  className,
  unit = '',
  restoreOnCommit = true,
  mixed = false,
  scrubRow = false,
}: SliderControlProps) {
  const { label: localize } = useI18n()
  // Values and bounds stay in meters; gestures and input use the displayed unit.
  const { isImperial, displayUnit, parseUnit, precision, step, toDisplay, toStored } =
    useLinearDisplay(unit, storedPrecision, storedStep)

  const [isEditing, setIsEditing] = useState(false)
  const [isDragging, setIsDragging] = useState(false)
  const [isHovered, setIsHovered] = useState(false)
  const [inputValue, setInputValue] = useState(toDisplay(value).toFixed(precision))
  // Live readout while dragging. Multi-edit previews write live overrides
  // instead of the scene, so `value` would otherwise stay frozen even though
  // the meshes are moving.
  const [dragDisplay, setDragDisplay] = useState<number | null>(null)

  const dragRef = useRef<{
    pointerId: number
    started: boolean
    editOnTap: boolean
    // Original value at drag start — preserved across modifier re-anchors so
    // undo/redo rolls back to the pre-drag state, not to a mid-drag anchor.
    originValue: number
    // Anchor pointer position and value — updated whenever modifier keys
    // change so the delta calculation continues smoothly from the current
    // position at the new step size.
    anchorX: number
    lastX: number
    handle: HTMLDivElement
    anchorValue: number
    stepMultiplier: number
  } | null>(null)
  const edgeRepeat = useRef<{ direction: number; timer: number } | null>(null)
  const stopEdgeRepeat = useCallback(() => {
    if (edgeRepeat.current) window.clearInterval(edgeRepeat.current.timer)
    edgeRepeat.current = null
  }, [])
  const labelRef = useRef<HTMLDivElement>(null)
  const readoutRef = useRef<HTMLDivElement>(null)
  const shown = dragDisplay ?? value
  const valueRef = useRef(shown)
  valueRef.current = shown

  const clamp = useCallback((val: number) => Math.min(Math.max(val, min), max), [min, max])
  // Apply a signed display-unit delta to a stored value, rounding in the
  // display unit and clamping in the stored unit.
  const applyDisplayDelta = useCallback(
    (storedValue: number, displayDelta: number, displayStep: number) =>
      clamp(
        toStored(
          Number.parseFloat(
            (toDisplay(storedValue) + displayDelta).toFixed(stepPrecision(displayStep)),
          ),
        ),
      ),
    [clamp, toDisplay, toStored],
  )

  useEffect(() => {
    if (!isEditing) {
      setInputValue(toDisplay(value).toFixed(precision))
    }
  }, [value, precision, isEditing, toDisplay])

  // Wheel support on the label
  useEffect(() => {
    const el = labelRef.current
    if (!el) return
    const handleWheel = (e: WheelEvent) => {
      if (isEditing) return
      e.preventDefault()
      const direction = e.deltaY < 0 ? 1 : -1
      const s = getAdjustedStep(step, e)
      const final = applyDisplayDelta(valueRef.current, direction * s, s)
      if (final !== valueRef.current) onChange(final)
      onCommit?.(final)
    }
    el.addEventListener('wheel', handleWheel, { passive: false })
    return () => el.removeEventListener('wheel', handleWheel)
  }, [isEditing, step, applyDisplayDelta, onChange, onCommit])

  // Arrow key support while hovered
  useEffect(() => {
    if (!isHovered || isEditing) return
    const handleKeyDown = (e: KeyboardEvent) => {
      let direction = 0
      if (e.key === 'ArrowUp' || e.key === 'ArrowRight') direction = 1
      else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') direction = -1
      if (direction !== 0) {
        e.preventDefault()
        const s = getAdjustedStep(step, e)
        const final = applyDisplayDelta(valueRef.current, direction * s, s)
        if (final !== valueRef.current) onChange(final)
        onCommit?.(final)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isHovered, isEditing, step, applyDisplayDelta, onChange, onCommit])

  useEffect(() => () => {
    stopEdgeRepeat()
    if (dragRef.current?.started) useScene.temporal.getState().resume()
    dragRef.current = null
  }, [stopEdgeRepeat])

  const handlePointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (isEditing || e.button !== 0 || !e.isPrimary || dragRef.current) return
      e.preventDefault()
      e.currentTarget.setPointerCapture(e.pointerId)
      dragRef.current = {
        pointerId: e.pointerId,
        started: false,
        editOnTap: scrubRow && !!readoutRef.current?.contains(e.target as Node),
        originValue: valueRef.current,
        anchorX: e.clientX,
        lastX: e.clientX,
        handle: e.currentTarget,
        anchorValue: valueRef.current,
        stepMultiplier: getStepMultiplier(e),
      }
    },
    [isEditing, scrubRow],
  )

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const drag = dragRef.current
      if (!drag || drag.pointerId !== e.pointerId) return
      const deltaX = e.clientX - drag.lastX
      drag.lastX = e.clientX
      let edge = 0
      if (scrubRow && e.pointerType === 'mouse' && (e.buttons & 1)) {
        if (e.clientX >= window.innerWidth - 2 && deltaX >= 0) edge = 1
        else if (e.clientX <= 1 && deltaX <= 0) edge = -1
      }
      if (!drag.started) {
        if (scrubRow && Math.abs(e.clientX - drag.anchorX) < 4 && !(edge && deltaX)) return
        drag.started = true
        setIsDragging(true)
        useScene.temporal.getState().pause()
      }
      const multiplier = getStepMultiplier(e)
      if (edge !== (edgeRepeat.current?.direction ?? 0)) {
        stopEdgeRepeat()
        if (edge) {
          const since = performance.now()
          const timer = window.setInterval(() => {
            const s = step * drag.stepMultiplier
            const ticks = Math.min(5, 1 + Math.floor((performance.now() - since) / 500))
            const next = applyDisplayDelta(valueRef.current, edge * ticks * s, s)
            // Re-anchor so dragging back from the edge starts at the repeated value.
            drag.anchorX = drag.lastX
            drag.anchorValue = next
            if (next === valueRef.current) return
            valueRef.current = next
            setDragDisplay(next)
            onChange(next)
          }, 50)
          edgeRepeat.current = { direction: edge, timer }
        }
      }
      // If modifier keys changed mid-drag, re-anchor from the current pointer
      // position and value — otherwise the accumulated dx would be applied
      // with a new step size and jump the value (e.g. pressing Cmd while
      // already far from the starting point would snap back toward it).
      if (multiplier !== drag.stepMultiplier) {
        drag.anchorX = e.clientX
        drag.anchorValue = valueRef.current
        drag.stepMultiplier = multiplier
        return
      }
      const { anchorX, anchorValue } = drag
      const dx = e.clientX - anchorX
      const s = step * multiplier
      // 4 px per step at default sensitivity
      const newValue = applyDisplayDelta(anchorValue, (dx / 4) * s, s)
      if (newValue !== valueRef.current) {
        valueRef.current = newValue
        setDragDisplay(newValue)
        onChange(newValue)
      }
    },
    [step, applyDisplayDelta, onChange, scrubRow, stopEdgeRepeat],
  )

  const finishPointer = useCallback(
    (e?: React.PointerEvent<HTMLDivElement>) => {
      const drag = dragRef.current
      if (!drag || (e && drag.pointerId !== e.pointerId)) return
      stopEdgeRepeat()
      const { originValue } = drag
      const finalVal = valueRef.current
      dragRef.current = null
      setIsDragging(false)
      if (drag.handle.hasPointerCapture(drag.pointerId)) {
        drag.handle.releasePointerCapture(drag.pointerId)
      }
      if (!drag.started) {
        if (
          drag.editOnTap &&
          e?.type === 'pointerup' &&
          readoutRef.current?.contains(document.elementFromPoint(e.clientX, e.clientY))
        ) {
          setInputValue(toDisplay(finalVal).toFixed(precision))
          setIsEditing(true)
        }
        return
      }

      if (originValue !== finalVal && restoreOnCommit) {
        onChange(originValue)
        useScene.temporal.getState().resume()
        onChange(finalVal)
        onCommit?.(finalVal)
      } else {
        useScene.temporal.getState().resume()
        onCommit?.(finalVal)
      }
      setDragDisplay(null)
    },
    [onChange, onCommit, restoreOnCommit, precision, toDisplay, stopEdgeRepeat],
  )

  useEffect(() => {
    if (!scrubRow || !isDragging) return
    const finish = () => finishPointer()
    window.addEventListener('blur', finish)
    return () => window.removeEventListener('blur', finish)
  }, [scrubRow, isDragging, finishPointer])

  const handleValueClick = useCallback(() => {
    setIsEditing(true)
    setInputValue(toDisplay(value).toFixed(precision))
  }, [value, precision, toDisplay])

  const submitValue = useCallback(() => {
    const spec = lingoUnitSpec(unit)
    let stored = spec
      ? parseMeasurement(inputValue, spec, {
          bareUnit: parseUnit ?? spec.unitId,
          system: isImperial ? 'us' : 'metric',
        })
      : null
    if (stored === null) {
      // Fallback: a bare number typed in the DISPLAY unit → convert to stored.
      const numValue = Number.parseFloat(inputValue)
      stored = Number.isFinite(numValue) ? toStored(numValue) : null
    }
    if (stored === null) {
      setInputValue(toDisplay(value).toFixed(precision))
    } else {
      const nextValue = clamp(toStored(Number.parseFloat(toDisplay(stored).toFixed(precision))))
      onChange(nextValue)
      onCommit?.(nextValue)
    }
    setIsEditing(false)
  }, [
    inputValue,
    unit,
    isImperial,
    parseUnit,
    onChange,
    onCommit,
    clamp,
    precision,
    value,
    toDisplay,
    toStored,
  ])

  const spec = lingoUnitSpec(unit)
  const hint =
    isEditing && spec
      ? measurementHint(inputValue, spec, {
          bareUnit: parseUnit ?? spec.unitId,
          system: isImperial ? 'us' : 'metric',
          displayUnit: parseUnit ?? spec.unitId,
          precision,
          clamp,
        })
      : null

  const handleInputKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.nativeEvent.isComposing || e.keyCode === 229) return
      if (e.key === 'Enter') {
        submitValue()
      } else if (e.key === 'Escape') {
        setInputValue(toDisplay(value).toFixed(precision))
        setIsEditing(false)
      } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault()
        const direction = e.key === 'ArrowUp' ? 1 : -1
        const adjustedStep = getAdjustedStep(step, e)
        const newV = applyDisplayDelta(value, direction * adjustedStep, adjustedStep)
        onChange(newV)
        setInputValue(toDisplay(newV).toFixed(precision))
      }
    },
    [submitValue, value, precision, step, applyDisplayDelta, onChange, toDisplay],
  )

  const displayValue = toDisplay(shown)
  const dragHandlers = {
    onPointerDown: handlePointerDown,
    onPointerMove: handlePointerMove,
    onPointerUp: finishPointer,
    onPointerCancel: finishPointer,
    onLostPointerCapture: finishPointer,
  }

  return (
    <div
      className={cn(
        'group flex h-7 w-full select-none items-center rounded-lg px-2 transition-colors',
        scrubRow && !isEditing && 'cursor-ew-resize touch-none',
        isDragging ? 'bg-white/5' : 'hover:bg-white/5',
        className,
      )}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      {...(scrubRow && dragHandlers)}
    >
      {/* Label — drag handle */}
      <div
        className={cn(
          'flex shrink-0 cursor-ew-resize items-center gap-1.5 text-xs transition-colors',
          isDragging ? 'text-foreground' : 'text-muted-foreground hover:text-foreground/80',
        )}
        {...(!scrubRow && dragHandlers)}
        ref={labelRef}
      >
        {/* Grip dots — 2×3 grid */}
        <div
          className={cn(
            'grid grid-cols-2 gap-[2.5px] transition-opacity',
            isDragging ? 'opacity-70' : 'opacity-25 group-hover:opacity-50',
          )}
        >
          {[...Array(6)].map((_, i) => (
            <div className="h-[2px] w-[2px] rounded-full bg-current" key={i} />
          ))}
        </div>
        <span className="font-medium">{typeof label === 'string' ? localize(label) : label}</span>
      </div>

      <div className="flex-1" />

      {/* Value — click to edit */}
      <div className="flex items-center text-xs" ref={readoutRef}>
        {isEditing ? (
          <>
            {hint && (
              <span className="mr-1 shrink-0 whitespace-nowrap text-[10px] text-muted-foreground/50 tabular-nums">
                {hint}
              </span>
            )}
            <input
              autoFocus
              className="w-14 bg-transparent p-0 text-right font-mono text-foreground outline-none selection:bg-primary/30"
              onBlur={submitValue}
              onChange={(e) => setInputValue(e.target.value)}
              onKeyDown={handleInputKeyDown}
              type="text"
              value={inputValue}
            />
            {displayUnit && (
              <span
                className={cn(
                  'ml-[1px] transition-opacity duration-150',
                  hint ? 'opacity-0' : 'text-muted-foreground/40',
                )}
              >
                {displayUnit}
              </span>
            )}
          </>
        ) : mixed && !isDragging ? (
          <div
            className={cn('flex items-center text-muted-foreground transition-colors hover:text-foreground', !scrubRow && 'cursor-text')}
            onClick={scrubRow ? undefined : handleValueClick}
          >
            <span className="font-mono tracking-tight">{localize('Mixed')}</span>
          </div>
        ) : (
          <div
            className={cn('flex items-center text-foreground/60 transition-colors hover:text-foreground', !scrubRow && 'cursor-text')}
            onClick={scrubRow ? undefined : handleValueClick}
          >
            <span className="font-mono tabular-nums tracking-tight" suppressHydrationWarning>
              {Number(displayValue.toFixed(precision)).toFixed(precision)}
            </span>
            {displayUnit && <span className="ml-[1px] text-muted-foreground">{displayUnit}</span>}
          </div>
        )}
      </div>
    </div>
  )
}

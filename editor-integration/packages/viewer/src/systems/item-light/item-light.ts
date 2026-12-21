import { useInteractive } from '@pascal-app/core'
import { Color, InstancedBufferAttribute, MathUtils, type Object3D, type Scene } from 'three'
import { registerEmitters } from './emitters'

import type { AnyNodeId, Interactive, LightEffect, SliderControl } from '@pascal-app/core'

export type LightRegistration = {
  nodeId: AnyNodeId
  effect: LightEffect
  toggleIndex: number
  sliderIndex: number
  sliderMin: number
  sliderMax: number
  hasSlider: boolean
}

export function itemLightRegistration(
  nodeId: AnyNodeId,
  effect: LightEffect,
  interactive: Interactive,
): LightRegistration {
  const toggleIndex = interactive.controls.findIndex((c) => c.kind === 'toggle')
  const sliderIndex = interactive.controls.findIndex((c) => c.kind === 'slider')
  const sliderControl =
    sliderIndex >= 0 ? (interactive.controls[sliderIndex] as SliderControl) : null

  return {
    nodeId,
    effect,
    toggleIndex,
    sliderIndex,
    hasSlider: sliderControl !== null,
    sliderMin: sliderControl?.min ?? 0,
    sliderMax: sliderControl?.max ?? 1,
  }
}

export function itemIntensity(reg: LightRegistration, values?: readonly unknown[]) {
  if (reg.toggleIndex >= 0 && !values?.[reg.toggleIndex]) return 0
  const raw = Number(values?.[reg.sliderIndex] ?? reg.sliderMin)
  const t =
    reg.hasSlider && reg.sliderMax > reg.sliderMin
      ? MathUtils.clamp((raw - reg.sliderMin) / (reg.sliderMax - reg.sliderMin), 0, 1)
      : 1
  return Math.max(0, MathUtils.lerp(...reg.effect.intensityRange, t))
}

// Convert the scene's authored candela to the common irradiance scale once.
export const candelaScale = 0.087
export function registerItemLight(
  scene: Scene,
  host: Object3D,
  reg: LightRegistration,
  onLevel?: (level: number) => void,
) {
  const { effect } = reg
  const color = new Color(effect.color)
  const power = new InstancedBufferAttribute(new Float32Array(3), 3)
  let last = -1
  return registerEmitters(scene, {
    mesh: host,
    centers: new InstancedBufferAttribute(new Float32Array(effect.offset), 3),
    power,
    reach: effect.distance && effect.distance > 0 ? effect.distance : 0,
    intensity: candelaScale,
    radius: 0.05,
    update() {
      const value = itemIntensity(reg, useInteractive.getState().items[reg.nodeId]?.controlValues)
      if (value === last) return
      last = value
      onLevel?.(value / Math.max(0.001, ...effect.intensityRange))
      power.setXYZ(0, color.r * value, color.g * value, color.b * value)
      power.needsUpdate = true
    },
  })
}

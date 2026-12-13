import { sceneRegistry, useInteractive } from '@pascal-app/core'
import { useFrame } from '@react-three/fiber'
import { useEffect, useRef } from 'react'
import { Color, InstancedBufferAttribute, MathUtils, type Object3D } from 'three'
import { type LightRegistration, useItemLightPool } from '../../store/use-item-light-pool'
import { registerEmitters } from './emitters'

export function itemIntensity(reg: LightRegistration, values?: readonly unknown[]) {
  if (reg.toggleIndex >= 0 && !values?.[reg.toggleIndex]) return 0
  const raw = Number(values?.[reg.sliderIndex] ?? reg.sliderMin)
  const t =
    reg.hasSlider && reg.sliderMax > reg.sliderMin
      ? MathUtils.clamp((raw - reg.sliderMin) / (reg.sliderMax - reg.sliderMin), 0, 1)
      : 1
  return Math.max(0, MathUtils.lerp(...reg.effect.intensityRange, t))
}

// Both the parametric editor and baked GLB viewer use these registrations.
export function ItemEmitter({ reg, object }: { reg: LightRegistration; object?: Object3D }) {
  const runtime = useRef<{ host: Object3D; reg: LightRegistration; release: () => void } | null>(
    null,
  )
  useEffect(
    () => () => {
      runtime.current?.release()
      runtime.current = null
    },
    [],
  )
  useFrame(({ scene }) => {
    const host = object ?? sceneRegistry.nodes.get(reg.nodeId)
    if (runtime.current?.host === host && runtime.current?.reg === reg) return
    runtime.current?.release()
    runtime.current = null
    if (!host) return
    const { effect } = reg
    const color = new Color(effect.color)
    const power = new InstancedBufferAttribute(new Float32Array(3), 3)
    let last = -1
    const release = registerEmitters(scene, {
      mesh: host,
      centers: new InstancedBufferAttribute(new Float32Array(effect.offset), 3),
      power,
      reach: effect.distance && effect.distance > 0 ? effect.distance : 0,
      intensity: 1,
      radius: 0.05,
      update() {
        const value = itemIntensity(reg, useInteractive.getState().items[reg.nodeId]?.controlValues)
        if (value === last) return
        last = value
        power.setXYZ(0, color.r * value, color.g * value, color.b * value)
        power.needsUpdate = true
      },
    })
    runtime.current = { host, reg, release }
  }, -1)
  return null
}

export function ItemLightSystem() {
  const registrations = useItemLightPool((s) => s.registrations)
  return (
    <>
      {Array.from(registrations, ([key, reg]) => (
        <ItemEmitter key={key} reg={reg} />
      ))}
    </>
  )
}

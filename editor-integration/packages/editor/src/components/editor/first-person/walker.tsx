import type { BVHEcctrlApi } from '@pascal-app/viewer'
import { useGLTF } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import { type RefObject, useEffect, useMemo } from 'react'
import { type AnimationClip, AnimationMixer, LoopOnce, type Object3D } from 'three'
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js'
import type { propSession } from './prop-actions'
import { type sitMotion, walkerRig } from './walker-rig'
import { cast, movementClip, useWalker } from './walker-state'

export const walkerAsset = '/walkers/cast.glb'
export function createWalker(scene: Object3D, animations: AnimationClip[]) {
  const root = clone(scene)
  root.traverse((obj) => {
    if ('isMesh' in obj) {
      obj.castShadow = true
      obj.frustumCulled = false
    }
  })
  const mixer = new AnimationMixer(root)
  const actions = new Map(animations.map((clip) => [clip.name, mixer.clipAction(clip)]))
  root.getObjectByName('Stool')?.removeFromParent()
  return { root, mixer, actions }
}

export function selectBody(root: Object3D, name: string) {
  for (const member of cast) root.getObjectByName(member.mesh)!.visible = member.mesh === name
  return root.getObjectByName(name)!
}

export function Walker({
  controller,
  crouched,
  paused,
  centerHeight,
  seat,
  props,
}: {
  controller: RefObject<BVHEcctrlApi | null>
  crouched: boolean
  paused: boolean
  centerHeight: number
  seat: RefObject<ReturnType<typeof sitMotion> | null>
  props: ReturnType<typeof propSession>
}) {
  const { scene, animations } = useGLTF(walkerAsset)
  const { index, seated } = useWalker()
  const body = cast[index]!
  const actor = useMemo(() => {
    const { root, mixer, actions } = createWalker(scene, animations)
    for (const key of ['Sitting_Enter', 'Sitting_Exit']) {
      const action = actions.get(key)!
      action.setLoop(LoopOnce, 1)
      action.clampWhenFinished = true
      action.timeScale = 1.55
    }
    return { root, mixer, actions, rig: walkerRig(root), current: '', air: 0 }
  }, [scene, animations])

  useEffect(
    () => () => {
      actor.mixer.stopAllAction()
      actor.current = ''
    },
    [actor],
  )
  useFrame((_, dt) => {
    const api = controller.current
    if (!api?.model) return
    if (paused && actor.current && !props.gesture) return
    actor.air = api.grounded ? 0 : actor.air + dt
    const { actions, mixer, rig, current } = actor
    let next: string = movementClip(api.speed, actor.air < 0.085, crouched)
    if (seated) {
      next =
        (!current && seat.current?.progress === 1) ||
        current === 'Sitting_Idle_Loop' ||
        (current === 'Sitting_Enter' && !actions.get(current)!.isRunning())
          ? 'Sitting_Idle_Loop'
          : 'Sitting_Enter'
    } else if (
      !crouched &&
      api.grounded &&
      api.speed <= 0.12 &&
      (current === 'Sitting_Idle_Loop' ||
        current === 'Sitting_Enter' ||
        (current === 'Sitting_Exit' && actions.get(current)!.isRunning()))
    ) {
      next = 'Sitting_Exit'
    }
    if (current !== next) {
      const action = actions.get(next)!
      action.reset().play()
      if (current) action.crossFadeFrom(actions.get(current)!, 0.14, false)
      actor.current = next
    }
    if (next === 'Walk_Loop' || next === 'Sprint_Loop' || next === 'Crouch_Fwd_Loop') {
      const stride = next === 'Walk_Loop' ? 1.34 : next === 'Sprint_Loop' ? 5 : 0.75
      actions.get(next)!.timeScale = Math.min(
        2.25,
        Math.max(0.6, api.speed / (stride * body.scale)),
      )
    }
    rig.restore()
    mixer.update(Math.min(dt, 0.1))
    if (seat.current) rig.sit(seat.current.lift, seat.current, body.scale)
    props.grip = rig.hands(props, body.scale, seated, api.speed)
  }, 2.4)
  useEffect(() => {
    selectBody(actor.root, body.mesh)
  }, [actor, body])
  // Apply the model offset in the capsule resize commit, not a frame later.
  return (
    <group position-y={9.81 / 1200 - centerHeight} name="WalkthroughActor" scale={body.scale}>
      <primitive object={actor.root} />
    </group>
  )
}

import { describe, expect, test } from 'bun:test'
import { readFile } from 'node:fs/promises'
import { AnimationMixer, SkinnedMesh, Vector3 } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { walkerRig } from './walker-rig'
import { cast, movementClip } from './walker-state'

describe('walkthrough characters', () => {
  test('locomotion uses actual speed, including a blocked walk and a crouched stride', () => {
    expect(movementClip(0, true, false)).toBe('Idle_Loop')
    expect(movementClip(1.25, true, false)).toBe('Walk_Loop')
    expect(movementClip(3.1, true, false)).toBe('Sprint_Loop')
    expect(movementClip(0, true, true)).toBe('Crouch_Idle_Loop')
    expect(movementClip(0.8, true, true)).toBe('Crouch_Fwd_Loop')
    expect(movementClip(3, false, false)).toBe('Jump_Loop')
  })
  test('six bodies share the animated rig and the seat pose lowers the head', async () => {
    const file = new URL('../../../../../../apps/editor/public/walkers/cast.glb', import.meta.url)
    const bytes = await readFile(file)
    const { scene, animations } = await new GLTFLoader().parseAsync(
      new Uint8Array(bytes).buffer,
      '',
    )
    const head = scene.getObjectByName('Head')!
    expect(cast).toHaveLength(6)
    for (const member of cast) {
      const body = scene.getObjectByName(member.mesh)
      expect(body).toBeInstanceOf(SkinnedMesh)
      if (body instanceof SkinnedMesh)
        expect(body.skeleton.getBoneByName('Head')?.uuid).toBe(head.uuid)
    }
    const rig = walkerRig(scene)
    expect(scene.getObjectByName('Stool')).toBeUndefined()
    const mixer = new AnimationMixer(scene)
    const heights = new Map<string, number>()
    for (const clip of animations) {
      const action = mixer.clipAction(clip)
      action.play()
      mixer.update(clip.duration / 2)
      heights.set(clip.name, head.getWorldPosition(new Vector3()).y)
      if (clip.name === 'Sitting_Idle_Loop') {
        const ankle = scene.getObjectByName('foot_l')!
        const before = ankle.getWorldPosition(new Vector3())
        rig.sit(-0.075)
        expect(ankle.getWorldPosition(new Vector3()).y).toBeCloseTo(before.y + 0.075, 4)
        rig.restore()
        expect(ankle.getWorldPosition(new Vector3()).distanceTo(before)).toBeLessThan(1e-6)
      }
      action.stop()
    }
    for (const name of [
      'Idle_Loop',
      'Walk_Loop',
      'Sprint_Loop',
      'Jump_Loop',
      'Crouch_Idle_Loop',
      'Crouch_Fwd_Loop',
      'Sitting_Enter',
      'Sitting_Idle_Loop',
      'Sitting_Exit',
    ])
      expect(heights.has(name)).toBe(true)
    expect(heights.get('Idle_Loop')!).toBeGreaterThan(1.45)
    expect(heights.get('Sitting_Idle_Loop')!).toBeLessThan(1.25)
    expect(heights.get('Crouch_Idle_Loop')!).toBeLessThan(1)
  })
})

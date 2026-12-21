import { expect, test } from 'bun:test'
import { Quaternion, Vector3 } from 'three'
import { interactionPulse } from './haptics'
import { compactPauses } from './take-timing'

const still = () =>
  Array.from({ length: 91 }, (_, i) => ({
    time: i / 30,
    eye: { position: new Vector3(), rotation: new Quaternion() },
    busy: false,
    activity: 'idle',
  }))

test('shorten long holds only, keep both boundaries, leave raw samples untouched', () => {
  const samples = still()
  const compact = compactPauses(samples)
  expect(compact.at(-1)!.time).toBeCloseTo(0.32)
  expect(samples.at(-1)!.time).toBe(3)
  expect(compact.every((frame, i) => !i || frame.time > compact[i - 1]!.time)).toBeTrue()
  expect(compactPauses(samples.slice(0, 20))).toHaveLength(20)
  expect(compactPauses([])).toEqual([])
})
test('retain gradual pans, slow walks, door movement and changes of pose', () => {
  for (const action of ['pan', 'walk', 'doors', 'pose']) {
    const samples = still()
    samples.forEach((s, i) => {
      if (action === 'pan') s.eye.rotation.setFromAxisAngle(new Vector3(0, 1, 0), i * 0.001)
      if (action === 'walk') s.eye.position.z = i * 0.001
      if (action === 'doors') s.busy = true
      if (action === 'pose') s.activity = String(Math.floor(i / 15))
    })
    expect(compactPauses(samples)).toEqual(samples)
  }
})
test('haptics fire on arrival, not during the same interaction or brief ray loss', () => {
  const pulse = interactionPulse()
  expect(pulse('door1', 0)).toBeTrue()
  expect(pulse('door1', 700)).toBeFalse()
  expect(pulse('', 750)).toBeFalse()
  expect(pulse('door1', 820)).toBeFalse()
  expect(pulse('door2', 1200)).toBeTrue()
  expect(pulse('', 1400)).toBeFalse()
  expect(pulse('door2', 2600)).toBeTrue()
})

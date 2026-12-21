import { expect, test } from 'bun:test'
import { installUniformWrites } from './uniform-writes'

test('uniform writes compare bits in the actual slice and invalidate after partial updates', () => {
  let writes = 0
  let gpu = {}
  const backend = {
    get: () => ({ buffer: gpu }),
    updateBinding(_binding: { buffer: Float32Array }) {
      writes++
    },
  }
  installUniformWrites(backend)
  const all = new Float32Array(6)
  const binding = {
    isUniformBuffer: true,
    buffer: all.subarray(2, 5),
    updateRanges: [] as unknown[],
  }
  const write = () => backend.updateBinding(binding)
  write()
  all[1] = 5
  write()
  expect(writes).toBe(1)
  all[2] = -0
  write()
  write()
  expect(writes).toBe(2)
  const words = new Uint32Array(all.buffer)
  words[4] = 0x7fc00001
  write()
  words[4] = 0x7fc00002
  write()
  expect(writes).toBe(4)
  gpu = {}
  write()
  binding.updateRanges = [{ start: 0, count: 1 }]
  write()
  binding.updateRanges = []
  write()
  write()
  expect(writes).toBe(7)
})

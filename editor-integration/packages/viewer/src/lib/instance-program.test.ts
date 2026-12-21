import { expect, test } from 'bun:test'
import { installBatchDraws } from './instance-program'

test('coalesces only identical ranges, preserving draw order, offsets and object type on errors', () => {
  const calls: unknown[] = []
  let fail = false
  const backend: Parameters<typeof installBatchDraws>[0] = {
    _draw(ro, _info, _data, _pipeline, _bindings, _buffers, params) {
      calls.push([ro.object.isBatchedMesh, params])
      if (fail) throw new Error('draw')
    },
  }
  installBatchDraws(backend)
  const item = {
    isBatchedMesh: true,
    name: 'item-batch',
    _multiDrawStarts: new Int32Array([8, 8, 8]),
    _multiDrawCounts: new Int32Array([30, 30, 30]),
    _multiDrawCount: 3,
    _multiDrawBytesPerElement: 2,
  }
  const ro = {
    object: item,
    getIndex: (): unknown => true,
    getIndirect: (): unknown => null,
    material: { transparent: false },
  }
  const run = () => backend._draw(ro, null, null, null, null, null, 'ordinary', null, null)
  run()
  expect(calls.pop()).toEqual([
    false,
    { firstVertex: 4, vertexCount: 30, instanceCount: 3, firstInstance: 0 },
  ])
  expect(item.isBatchedMesh).toBe(true)
  ro.getIndex = () => null
  run()
  expect(calls.pop()).toEqual([
    false,
    { firstVertex: 8, vertexCount: 30, instanceCount: 3, firstInstance: 0 },
  ])
  item._multiDrawStarts[2] = 14
  run()
  expect(calls.pop()).toEqual([true, 'ordinary'])
  item._multiDrawStarts[2] = 8
  ro.material.transparent = true
  run()
  expect(calls.pop()).toEqual([true, 'ordinary'])
  ro.material.transparent = false
  ro.getIndirect = () => true
  run()
  expect(calls.pop()).toEqual([true, 'ordinary'])
  ro.getIndirect = () => null
  fail = true
  expect(run).toThrow('draw')
  expect(item.isBatchedMesh).toBe(true)
})

test('mixed LOD keeps each visible instance ID and merges only adjacent runs', () => {
  const calls: unknown[] = []
  const backend: Parameters<typeof installBatchDraws>[0] = {
    _draw(ro, _info, _data, _pipeline, _bindings, _buffers, params) {
      calls.push([ro.object.isBatchedMesh, params])
    },
  }
  installBatchDraws(backend)
  const item = {
    isBatchedMesh: true,
    name: 'item-batch',
    _multiDrawStarts: new Int32Array([8, 8, 16, 16, 16, 8]),
    _multiDrawCounts: new Int32Array([30, 30, 15, 15, 12, 30]),
    _multiDrawCount: 6,
    _multiDrawBytesPerElement: 4,
  }
  const ro = { object: item, getIndex: (): unknown => true, getIndirect: () => null, material: {} }
  const stats = {
    update(object: typeof item, size: number, instances: number) {
      expect(object.isBatchedMesh).toBe(true)
      calls.push([size, instances])
    },
  }
  const pass = {
    drawIndexed(...args: number[]) {
      calls.push(args)
    },
    draw(...args: number[]) {
      calls.push(args)
    },
  }
  const run = () => backend._draw(ro, stats, null, null, null, null, null, pass, null)
  run()
  expect(calls).toEqual([
    [false, { firstVertex: 2, vertexCount: 30, instanceCount: 2, firstInstance: 0 }],
    [15, 2, 4, 0, 2],
    [15, 2],
    [12, 1, 4, 0, 4],
    [12, 1],
    [30, 1, 2, 0, 5],
    [30, 1],
  ])
  calls.length = 0
  ro.getIndex = () => null
  run()
  expect(calls).toEqual([
    [false, { firstVertex: 8, vertexCount: 30, instanceCount: 2, firstInstance: 0 }],
    [15, 2, 16, 2],
    [15, 2],
    [12, 1, 16, 4],
    [12, 1],
    [30, 1, 8, 5],
    [30, 1],
  ])
})

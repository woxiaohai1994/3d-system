const test = require('node:test')
const assert = require('node:assert/strict')
const { checkPerformance, route, referenceHome } = require('./performance-budget.cjs')
const result = () => ({
  build: 'oak-1',
  graphHash: 'hash',
  errors: [],
  marks: { visible: 1200, settled: 1500 },
  steps: route.split(' ').map((k) => ({ k, max: 16, n: 40 })),
  orbit: {
    n: 1200,
    pixels: [1920, 1080],
    clay: true,
    shading: 'rendered',
    samples: 4,
    hz: 60,
    p95: 16.7,
    max: 16.8,
    over25: 0,
  },
})
test('passes a complete route and rejects cold, slow, or partial runs', () => {
  const r = result()
  assert.deepEqual(checkPerformance(r, 'release'), [])
  r.marks.visible = 10000
  r.steps[2].max = 300
  delete r.orbit.p95
  assert.equal(checkPerformance(r, 'regression').length, 3)
  r.steps.pop()
  assert.ok(checkPerformance(r, 'release').includes('操作路线不完整'))
})
test('steady average cannot mask a hitch or reduced resolution', () => {
  const r = result()
  r.orbit.max = 33.4
  r.orbit.over25 = 1
  r.orbit.pixels = [1156, 950]
  assert.deepEqual(checkPerformance(r, 'regression'), [])
  assert.equal(checkPerformance(r, 'release').length, 3)
})

test('profiling samples cannot qualify a release', () => {
  const r = result()
  r.orbit.profile = { 'frame-cpu': { median: 8 } }
  assert.deepEqual(checkPerformance(r, 'release'), ['性能诊断采样不能作为交付结果'])
})

test('the reference home must reuse programs and every batch on all appearance changes', () => {
  const r = result()
  r.graphHash = referenceHome
  for (const step of r.steps)
    Object.assign(step, {
      sh: 0, pipes: 0, asyncPipes: 0, batches: { initial: 44, current: 44, retained: 44 },
    })
  assert.deepEqual(checkPerformance(r, 'release'), [])
  r.steps[0].sh = 1
  r.steps[1].pipes = 1
  delete r.steps[2].asyncPipes
  r.steps[3].batches.retained = 43
  assert.equal(checkPerformance(r, 'release').length, 4)
  r.steps[4].sh = 2
  r.steps[5].batches.current++
  r.steps[6].asyncPipes = 1
  assert.equal(checkPerformance(r, 'release').length, 7)
})

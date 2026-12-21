// Loaded by Playwright only. Batch timestamp readback until after the route to avoid GPU waits.
module.exports = function installFrameProfiler() {
  const passthrough = (_, fn) => fn()
  window.timeViewerSample = passthrough
  window.startViewerProfile = (renderer, ready) => {
    const device = renderer.backend.device
    const count = 4096
    const querySet = device.features.has('timestamp-query')
      ? device.createQuerySet({ type: 'timestamp', count })
      : null
    const values = new Map()
    function sample(key, ms) {
      if (!values.has(key)) values.set(key, [])
      values.get(key).push(ms)
    }
    let frame = 0
    let active = false
    const recorded = []
    const makeEncoder = device.createCommandEncoder
    if (querySet)
      device.createCommandEncoder = function (...args) {
        const encoder = makeEncoder.apply(this, args)
        if (!active) return encoder
        const begin = encoder.beginRenderPass
        encoder.beginRenderPass = function (descriptor) {
          if (!active || descriptor.timestampWrites) return begin.call(this, descriptor)
          const i = 2 * recorded.length
          if (i >= count) throw Error('GPU 查询数量超限，请缩短诊断路线')
          recorded.push({ frame, label: descriptor.label || 'render' })
          return begin.call(this, {
            ...descriptor,
            timestampWrites: {
              querySet,
              beginningOfPassWriteIndex: i,
              endOfPassWriteIndex: i + 1,
            },
          })
        }
        return encoder
      }
    window.timeViewerSample = (name, fn) => {
      if (!ready()) return fn()
      const main = name === 'frame-cpu'
      if (main) active = ++frame % 16 === 0
      const start = performance.now()
      try {
        return fn()
      } finally {
        if (main) active = false
        sample(name, performance.now() - start)
      }
    }
    return async () => {
      window.timeViewerSample = passthrough
      if (querySet) {
        device.createCommandEncoder = makeEncoder
        const size = recorded.length * 16
        if (!size) throw Error('未捕获渲染通道')
        const temp = device.createBuffer({
          size,
          usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC,
        })
        const read = device.createBuffer({
          size,
          usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
        })
        try {
          const encoder = makeEncoder.call(device)
          encoder.resolveQuerySet(querySet, 0, recorded.length * 2, temp, 0)
          encoder.copyBufferToBuffer(temp, 0, read, 0, size)
          device.queue.submit([encoder.finish()])
          await read.mapAsync(GPUMapMode.READ)
          const data = new BigUint64Array(read.getMappedRange())
          const spans = new Map()
          recorded.forEach(({ frame, label }, index) => {
            const start = data[2 * index],
              stop = data[2 * index + 1]
            if (!start || stop < start) throw Error('无效的 GPU 时间戳')
            const span = spans.get(frame) || { start, stop, n: 0 }
            if (start < span.start) span.start = start
            if (stop > span.stop) span.stop = stop
            sample('pass ' + ++span.n + ' ' + label, Number(stop - start) / 1e6)
            spans.set(frame, span)
          })
          // The envelope includes gaps and overlap. Do not sum overlapping passes.
          for (const { start, stop } of spans.values())
            sample('gpu-span', Number(stop - start) / 1e6)
          read.unmap()
        } finally {
          read.destroy()
          temp.destroy()
          querySet.destroy()
        }
      }
      return Object.fromEntries(
        Array.from(values, ([name, series]) => {
          series.sort((a, b) => a - b)
          const percentile = (q) => +series[Math.floor(series.length * q)].toFixed(3)
          return [
            name,
            {
              n: series.length,
              median: percentile(0.5),
              p95: percentile(0.95),
              max: +series.at(-1).toFixed(3),
            },
          ]
        }),
      )
    }
  }
}

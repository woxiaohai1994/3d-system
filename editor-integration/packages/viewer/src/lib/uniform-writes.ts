type Uniform = {
  isUniformBuffer?: boolean
  buffer: ArrayBufferView
  updateRanges: unknown[]
}
type Backend = {
  get(binding: Uniform): { buffer?: object }
  updateBinding(binding: Uniform): void
}

// Three r186 also updates plain node buffers on every render, even when
// all lenses use the same instance matrices. Compare actual bits, including
// integer uniforms, signed zero and NaN payloads, against the last GPU write.
export function installUniformWrites(backend: Backend) {
  const upload = backend.updateBinding
  const snapshots = new WeakMap<
    object,
    { source: ArrayBufferView; words: Uint32Array; last: Uint32Array }
  >()
  backend.updateBinding = function (binding) {
    if (!binding.isUniformBuffer) return upload.call(this, binding)
    const gpu = this.get(binding).buffer
    const source = binding.buffer
    if (!gpu) return upload.call(this, binding)
    if (
      binding.updateRanges.length ||
      !ArrayBuffer.isView(source) ||
      source.byteLength > 65536 ||
      source.byteOffset % 4 ||
      source.byteLength % 4
    ) {
      snapshots.delete(gpu)
      return upload.call(this, binding)
    }
    const previous = snapshots.get(gpu)
    if (!previous || previous.source !== source) {
      upload.call(this, binding)
      const words = new Uint32Array(source.buffer, source.byteOffset, source.byteLength / 4)
      snapshots.set(gpu, { source, words, last: words.slice() })
      return
    }
    const { words, last } = previous
    for (let i = 0; i < words.length; i++) {
      if (words[i] === last[i]) continue
      upload.call(this, binding)
      last.set(words)
      return
    }
  }
}

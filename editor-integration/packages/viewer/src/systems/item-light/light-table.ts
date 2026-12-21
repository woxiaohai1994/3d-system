import { DataTexture, FloatType, RGBAFormat } from 'three'
import { texture } from 'three/tsl'
export const textureWidth = 2048

export function table() {
  const channels = 4
  let data = new Float32Array(textureWidth * channels)
  const make = () => {
    const map = new DataTexture(
      data,
      textureWidth,
      data.length / (textureWidth * channels),
      RGBAFormat,
      FloatType,
    )
    map.needsUpdate = true
    return map
  }
  const node = texture(make())
  return {
    node,
    get capacity() {
      return data.length / channels
    },
    upload(values: Float32Array) {
      if (values.length > data.length) {
        node.value.dispose()
        data = new Float32Array(2 ** Math.ceil(Math.log2(values.length)))
        node.value = make()
      }
      data.set(values)
      node.value.needsUpdate = true
    },
    dispose() {
      node.value.dispose()
    },
  }
}

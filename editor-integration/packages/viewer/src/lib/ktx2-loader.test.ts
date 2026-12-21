import { expect, test } from 'bun:test'
import { ktx2Loader } from './ktx2-loader'

test('the shared KTX2 loader keeps the package-relative, offline Basis runtime', () => {
  expect((ktx2Loader as unknown as { transcoderPath: string }).transcoderPath).toBe('')
})

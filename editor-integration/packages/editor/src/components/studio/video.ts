import { downloadCameraBlob } from './download'
import { TAKE_FPS } from '../editor/first-person/take-timing'

export type TakeFormat = {
  width: number
  height: number
  name?: string
  view: 'original' | 'eye' | 'follow'
}
export type TakeWriter = {
  add: (frame: HTMLCanvasElement | ImageBitmap) => Promise<void>
  finish: () => Promise<void>
  cancel: () => void
}

export async function createTakeWriter({
  width,
  height,
  view,
  name,
}: TakeFormat): Promise<TakeWriter> {
  const { Output, Mp4OutputFormat, BufferTarget, CanvasSource, canEncodeVideo } = await import(
    'mediabunny'
  )
  const bitrate = 6_000_000
  if (!(await canEncodeVideo('avc', { width, height, bitrate })))
    throw new Error('H.264 unavailable')
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')!
  const target = new BufferTarget()
  const output = new Output({ format: new Mp4OutputFormat(), target })
  const source = new CanvasSource(canvas, { codec: 'avc', bitrate })
  output.addVideoTrack(source, { frameRate: TAKE_FPS })
  await output.start()
  let index = 0
  return {
    async add(frame) {
      context.drawImage(frame, 0, 0, width, height)
      await source.add(index++ / TAKE_FPS, 1 / TAKE_FPS)
    },
    async finish() {
      await output.finalize()
      if (!target.buffer) throw new Error('No video')
      downloadCameraBlob(
        new Blob([target.buffer], { type: 'video/mp4' }),
        name
          ? name + '.mp4'
          : `漫游-${view === 'original' ? '原视角' : view === 'follow' ? '第三人称' : '第一人称'}-${Date.now()}.mp4`,
      )
    },
    cancel() {
      if (output.state !== 'finalized') void output.cancel().catch(() => {})
    },
  }
}

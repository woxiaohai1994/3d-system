import { createTakeWriter, type TakeFormat, type TakeWriter } from '@pascal-app/editor'

// Plain LAN HTTP on a phone may lack WebCodecs. Encode on localhost in both
// modes. One frame in flight keeps a slow encoder from queuing the entire take.
export async function phoneWriter(ws: WebSocket, format: TakeFormat): Promise<TakeWriter> {
  const canvas = document.createElement('canvas')
  canvas.width = format.width
  canvas.height = format.height
  const context = canvas.getContext('2d')!
  let abort: (() => void) | undefined
  const send = (data: string | Blob) =>
    new Promise<void>((resolve, reject) => {
      const end = (ok: boolean) => {
        clearTimeout(timer)
        ws.removeEventListener('message', reply)
        ws.removeEventListener('close', fail)
        abort = undefined
        if (ok) resolve()
        else reject(new Error('Frame relay stopped'))
      }
      const fail = () => end(false)
      const reply = ({ data }: MessageEvent) => {
        if (data === 'film:ok' || data === 'film:error') end(data === 'film:ok')
      }
      const timer = setTimeout(fail, 15000)
      abort = fail
      ws.addEventListener('message', reply)
      ws.addEventListener('close', fail)
      if (ws.readyState === WebSocket.OPEN) ws.send(data)
      else fail()
    })
  await send('film:' + JSON.stringify(format))
  let cancelled = false
  return {
    async add(frame) {
      context.drawImage(frame, 0, 0, format.width, format.height)
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, 'image/jpeg', 0.93),
      )
      if (!blob || blob.size > 1024 * 1024) throw new Error('Invalid frame')
      if (!cancelled) await send(blob)
    },
    finish: () => send('film:end'),
    cancel() {
      if (cancelled) return
      cancelled = true
      abort?.()
      if (ws.readyState === WebSocket.OPEN) ws.send('film:cancel')
    },
  }
}

export function receivePhoneFilm(socket: WebSocket) {
  let writer: TakeWriter | undefined
  let disposed = false
  let count = 0
  let busy = false
  const reply = (ok: boolean) => {
    if (!disposed && socket.readyState === WebSocket.OPEN)
      socket.send(ok ? 'film:ok' : 'film:error')
  }
  async function receive({ data }: MessageEvent) {
    if (!(data instanceof Blob) && !(typeof data === 'string' && data.startsWith('film:'))) return
    if (busy) {
      reply(false)
      return
    }
    busy = true
    try {
      if (data === 'film:cancel') {
        writer?.cancel()
        writer = undefined
        return
      }
      if (data instanceof Blob) {
        if (!writer || ++count > 3602) throw new Error('Unexpected frame')
        const bitmap = await createImageBitmap(data)
        try {
          await writer.add(bitmap)
        } finally {
          bitmap.close()
        }
      } else if (data === 'film:end') {
        if (!writer || !count) throw new Error('Empty take')
        await writer.finish()
        writer = undefined
      } else {
        const format = JSON.parse(data.slice(5))
        if (
          ![format.width, format.height].every(
            (n) => Number.isInteger(n) && n > 0 && n <= 1280 && n % 2 === 0,
          ) ||
          !['original', 'eye', 'follow'].includes(format.view)
        )
          throw new Error('Invalid format')
        count = 0
        writer?.cancel()
        writer = await createTakeWriter(format)
        if (disposed) writer.cancel()
      }
      reply(true)
    } catch {
      writer?.cancel()
      writer = undefined
      reply(false)
    } finally {
      busy = false
    }
  }
  socket.addEventListener('message', receive)
  return () => {
    disposed = true
    socket.removeEventListener('message', receive)
    writer?.cancel()
  }
}

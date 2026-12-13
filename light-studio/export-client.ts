import { OrbRenderer } from './renderer'
import { timing, type Settings } from './model'

export function exportMovie(
  s: Settings,
  report: (value: number, label: string) => void,
  signal: AbortSignal,
): Promise<string> {
  const { frames, loopCount } = timing(s)
  const surface = document.createElement('canvas')
  const gpu = new OrbRenderer(surface)
  gpu.resize(s.width, (s.width * 9) / 16)
  let frame = 0
  let still: Blob | undefined
  const socket = new WebSocket(new URL('/encode', location.href).href.replace(/^http/, 'ws'))
  return new Promise((resolve, reject) => {
    let finished = false
    const end = (error?: Error, url?: string) => {
      if (finished) return
      finished = true
      signal.removeEventListener('abort', abort)
      socket.close()
      gpu.dispose()
      if (error) reject(error)
      else resolve(url!)
    }
    const abort = () => end(new DOMException('已取消导出。', 'AbortError'))
    signal.addEventListener('abort', abort, { once: true })
    socket.onopen = () =>
      socket.send(
        JSON.stringify({
          width: s.width,
          height: (s.width * 9) / 16,
          fps: s.fps,
          frames,
          loops: loopCount,
        }),
      )
    socket.onerror = () => end(Error('未能连接本地编码服务。'))
    socket.onclose = () => {
      if (!finished) end(Error('导出连接已中断，请重试。'))
    }
    socket.onmessage = async (event) => {
      try {
        const m = JSON.parse(event.data)
        if (m.type === 'error') throw Error(m.message)
        if (m.type === 'done') {
          end(undefined, m.url)
          return
        }
        if (m.type === 'encoding') {
          report(0.98, '正在封装视频…')
          return
        }
        if (m.type !== 'ready' || finished) return
        let blob = still
        if (!blob) {
          gpu.draw(s, frame / frames)
          blob = await new Promise<Blob>((ok, fail) =>
            surface.toBlob((b) => (b ? ok(b) : fail(Error('生成视频帧失败。'))), 'image/png'),
          )
          if (s.mode.patch.effect === 'steady') still = blob
        }
        if (finished) return
        socket.send(blob)
        frame++
        report((0.96 * frame) / frames, '正在渲染第 ' + frame + ' / ' + frames + ' 帧')
      } catch (e) {
        end(e)
      }
    }
  })
}

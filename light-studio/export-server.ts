import { spawn } from 'node:child_process'
import { mkdtemp, rm, unlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { once } from 'node:events'

type ExportSpec = { width: number; height: number; fps: number; frames: number; loops: number }
function validate(v: ExportSpec) {
  if (
    ![1280, 1920].includes(v.width) ||
    v.height !== (v.width * 9) / 16 ||
    ![24, 25, 30, 60].includes(v.fps) ||
    !Number.isInteger(v.frames) ||
    v.frames < 1 ||
    v.frames > 270000 ||
    !Number.isInteger(v.loops) ||
    v.loops < 1 ||
    v.loops > 4
  )
    throw Error('无效的导出尺寸或循环设置。')
}
const finals = new Map<string, { path: string; dir: string }>()
export function download(id: string, name: string | null) {
  const entry = finals.get(id)
  const filename = (name || 'Luma-loop').replace(/[^\p{L}\p{N}._×-]/gu, '-').slice(0, 90)
  return entry
    ? new Response(Bun.file(entry.path), {
        headers: {
          'Content-Type': 'video/quicktime',
          'Content-Disposition':
            'attachment; filename="Luma-loop.mov"; filename*=UTF-8\'\'' +
            encodeURIComponent(filename) +
            '.mov',
          'Cache-Control': 'no-store',
        },
      })
    : new Response('文件已过期，请重新导出。', { status: 404 })
}
function encode(executable: string, args: string[]) {
  const process = spawn(
    executable,
    ['-hide_banner', '-loglevel', 'error', '-nostdin', '-y', ...args],
    { windowsHide: true, stdio: 'pipe' },
  )
  let errors = ''
  process.stderr.on('data', (data) => {
    errors = (errors + data.toString()).slice(-1400)
  })
  process.stdin.on('error', () => {})
  const done = new Promise<void>((resolve, reject) => {
    process.once('error', reject)
    process.once('close', (code) =>
      code === 0 ? resolve() : reject(Error(errors.trim() || '视频编码已中断。')),
    )
  })
  // Process failures can arrive while waiting for the next frame.
  done.catch(() => {})
  return { process, done }
}
export class ExportJob {
  dir = ''
  spec?: ExportSpec
  worker?: ReturnType<typeof encode>
  closed = false
  written = 0
  busy = false
  constructor(
    private binary: string,
    private send: (data: object) => void,
  ) {}
  async start(spec: ExportSpec) {
    validate(spec)
    if (this.spec) throw Error('导出任务已经开始。')
    this.spec = spec
    this.dir = await mkdtemp(join(tmpdir(), 'luma-export-'))
    if (this.closed) {
      await this.clean()
      return
    }
    const args = [
      '-f',
      'image2pipe',
      '-framerate',
      String(spec.fps),
      '-c:v',
      'png',
      '-i',
      'pipe:0',
      '-an',
      '-vf',
      'scale=out_color_matrix=bt709:out_range=tv,format=yuva444p10le',
      '-threads',
      '4',
      '-c:v',
      'prores_ks',
      '-profile:v',
      '4444',
      '-alpha_bits',
      '8',
      '-color_primaries',
      'bt709',
      '-color_trc',
      'iec61966-2-1',
      '-colorspace',
      'bt709',
      '-video_track_timescale',
      '60000',
      join(this.dir, 'cycle.mov'),
    ]
    this.worker = encode(this.binary, args)
    this.send({ type: 'ready' })
  }
  async frame(data: Uint8Array) {
    const spec = this.spec
    if (!spec || !this.worker || this.written >= spec.frames) throw Error('帧顺序错误。')
    const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
    if (
      data.length < 33 ||
      view.getUint32(0) !== 0x89504e47 ||
      view.getUint32(16) !== spec.width ||
      view.getUint32(20) !== spec.height
    )
      throw Error('导出的画面尺寸与设置不一致。')
    const { process, done } = this.worker
    if (process.stdin.destroyed) {
      await done
      throw Error('编码器已经关闭。')
    }
    if (!process.stdin.write(data)) await Promise.race([once(process.stdin, 'drain'), done])
    if (this.closed) return
    this.written++
    if (this.written < spec.frames) {
      this.send({ type: 'ready' })
      return
    }
    this.send({ type: 'encoding' })
    process.stdin.end()
    await done
    if (this.closed) return
    let output = join(this.dir, 'cycle.mov')
    if (spec.loops > 1) {
      const repeated = join(this.dir, 'loop.mov')
      this.worker = encode(this.binary, [
        '-stream_loop',
        String(spec.loops - 1),
        '-i',
        output,
        '-map',
        '0:v:0',
        '-c',
        'copy',
        '-frames:v',
        String(spec.frames * spec.loops),
        '-video_track_timescale',
        '60000',
        repeated,
      ])
      this.worker.process.stdin.end()
      await this.worker.done
      if (this.closed) return
      await unlink(output)
      output = repeated
    }
    const id = crypto.randomUUID()
    const dir = this.dir
    finals.set(id, { dir, path: output })
    this.dir = ''
    setTimeout(
      () => {
        finals.delete(id)
        void rm(dir, { recursive: true, force: true }).catch(() => {})
      },
      60 * 60 * 1000,
    ).unref()
    this.send({ type: 'done', url: '/download/' + id })
  }
  async clean() {
    this.closed = true
    if (this.worker) {
      this.worker.process.kill()
      await this.worker.done.catch(() => {})
    }
    if (this.dir)
      await rm(this.dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }).catch(
        () => {},
      )
  }
}

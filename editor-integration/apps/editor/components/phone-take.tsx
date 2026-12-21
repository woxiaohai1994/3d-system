import type { TakeCommand, TakeStatus } from '@pascal-app/editor'
import { useWalker } from '@pascal-app/editor/phone'
import { Circle, Square, X } from 'lucide-react'
import { useState } from 'react'

export function PhoneTake({
  command,
  status,
  follow,
}: {
  command: (take: TakeCommand) => void
  status: TakeStatus
  follow: boolean
}) {
  const [discard, setDiscard] = useState(false)
  const [short, setShort] = useState(true)
  const [choice, setChoice] = useState<'eye' | 'follow' | 'original'>()
  const { views } = status
  const droneOnly = views.length === 1 && views[0] === 'drone'
  const view = choice ?? (views.length > 1 || droneOnly ? 'original' : follow ? 'follow' : 'eye')
  const { phase, seconds, compact, message, progress } = status
  const hidden = useWalker((s) => s.controlsHidden)
  if (hidden && phase === 'idle') return null
  if (discard && phase === 'review')
    return (
      <div className="fixed inset-0 z-[90] grid phone-safe place-items-center bg-black/30 p-4 text-white">
        <div role="alertdialog" className="grid w-full max-w-xs gap-4 rounded-2xl bg-zinc-900 p-5">
          <p>结束后将清除本次录制，已下载的视频会保留。</p>
          <div className="flex gap-2">
            <button
              type="button"
              className="min-h-11 flex-1 rounded-xl bg-zinc-700"
              onClick={() => setDiscard(false)}
            >
              返回导出
            </button>
            <button
              type="button"
              className="min-h-11 flex-1 rounded-xl bg-white text-black"
              onClick={() => {
                setDiscard(false)
                command('clear')
              }}
            >
              结束录制
            </button>
          </div>
        </div>
      </div>
    )
  if (phase === 'idle' || phase === 'recording') {
    const recording = phase === 'recording'
    return (
      <div
        className="fixed z-[80] text-white"
        style={{
          left: 'calc(14px + env(safe-area-inset-left))',
          top: 'calc(62px + env(safe-area-inset-top))',
        }}
      >
        <button
          type="button"
          aria-label={recording ? '停止录制' : '开始录制'}
          className="flex min-h-11 min-w-11 touch-none items-center justify-center gap-2 rounded-full border border-white/30 bg-zinc-950/60 px-3 text-sm tabular-nums"
          onClick={() => {
            setChoice(undefined)
            command(recording ? 'stop' : 'start')
          }}
        >
          {recording ? (
            <>
              <Square size={16} fill="currentColor" className="text-red-400" />
              {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}
              {seconds >= 100 ? ' / 2:00' : ''}
            </>
          ) : (
            <Circle size={18} fill="#fb4242" stroke="white" />
          )}
        </button>
        {message && (
          <span role="status" className="rounded bg-black/70 px-2 text-sm">
            {message}
          </span>
        )}
      </div>
    )
  }
  return (
    <div className="fixed inset-0 z-[90] grid phone-safe touch-none place-items-center bg-black/30 p-3 text-white">
      <div
        role="dialog"
        aria-label="导出漫游"
        className="relative grid max-h-[calc(90dvh-env(safe-area-inset-top)-env(safe-area-inset-bottom))] w-full max-w-xs touch-pan-y gap-3 overflow-auto rounded-2xl bg-zinc-900/95 p-5 shadow-xl"
      >
        {phase === 'exporting' ? (
          <>
            <div role="status">正在导出到电脑 · {progress}%</div>
            <progress className="w-full accent-white" max={100} value={progress} />
            <button
              type="button"
              className="min-h-11 rounded-xl bg-zinc-700"
              onClick={() => command('cancel')}
            >
              取消导出
            </button>
          </>
        ) : (
          <>
            <div className="font-medium">
              导出漫游 · {(short ? compact : seconds).toFixed(1)} 秒
            </div>
            <button
              type="button"
              aria-label="结束本次录制"
              className="absolute top-2 right-2 grid size-11 place-items-center"
              onClick={() => setDiscard(true)}
            >
              <X size={19} />
            </button>
            {droneOnly ? (
              <div className="text-sm">无人机视角</div>
            ) : (
              <div className="flex gap-1 rounded-xl bg-black/40 p-1">
                {(['original', 'eye', 'follow'] as const).map((mode) =>
                  mode === 'original' && views.length < 2 ? null : (
                    <button
                      key={mode}
                      type="button"
                      className="min-h-11 flex-1 rounded-lg text-sm aria-pressed:bg-zinc-600"
                      aria-pressed={view === mode}
                      onClick={() => setChoice(mode)}
                    >
                      {mode === 'original' ? '原视角' : mode === 'follow' ? '第三人称' : '第一人称'}
                    </button>
                  ),
                )}
              </div>
            )}
            {!droneOnly && views.includes('drone') && (
              <span className="text-xs text-zinc-300">无人机片段保留飞行视角</span>
            )}
            <label className="flex min-h-9 items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="size-5 accent-white"
                checked={short}
                onChange={(e) => setShort(e.target.checked)}
              />
              自动缩短停顿
            </label>
            {message && (
              <span role="status" className="text-sm">
                {message}
              </span>
            )}
            <button
              type="button"
              className="min-h-11 rounded-xl bg-white font-medium text-black"
              onClick={() => command(short ? `${view}-short` : view)}
            >
              导出 MP4 到电脑
            </button>
          </>
        )}
      </div>
    </div>
  )
}

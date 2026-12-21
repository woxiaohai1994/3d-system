'use client'

import {
  currentWalkthroughView,
  finishPhoneWalkthrough,
  isPadInput,
  isWalkthroughPose,
  sendPad,
  takeCommand,
  useEditor,
  useFirstPersonHud,
  useScene,
  useWalker,
  useWalkTake,
  type WalkthroughPose,
  walkerCast,
} from '@pascal-app/editor'
import { useI18n } from '@pascal-app/editor/i18n'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@pascal-app/editor/ui/dialog'
import { QRCodeSVG } from 'qrcode.react'
import { useEffect, useRef, useState } from 'react'
import { receivePhoneFilm } from './phone-film'
import { WalkthroughMirror } from './walkthrough-mirror'

export function PhoneSession({
  onClose,
  onPair,
  initialView,
}: {
  onClose: () => void
  onPair?: (url: string) => void
  initialView?: 'walk' | 'third' | 'drone'
}) {
  const { t } = useI18n()
  const closeRef = useRef(onClose)
  useEffect(() => {
    closeRef.current = onClose
  }, [onClose])
  const [socket, setSocket] = useState<WebSocket>()
  const [url, setUrl] = useState('')
  const [status, setStatus] = useState<'pair' | 'connected' | 'waiting' | 'local' | 'remote'>(
    'pair',
  )
  useEffect(() => {
    if (socket && status === 'local') return receivePhoneFilm(socket)
  }, [socket, status])
  const [error, setError] = useState('')
  const [phones, setPhones] = useState<{ id: string; name: string; enabled: boolean }[]>()
  const [installNote, setInstallNote] = useState('')
  const [epoch, restart] = useState(0)
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    let ws: WebSocket | undefined
    let remote = false
    let local = false
    let lastPose: WalkthroughPose | undefined
    let startView = initialView
    let disposed = false
    function send(data: unknown) {
      if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(data))
    }
    function hud() {
      if (!remote) return
      const { index, follow, seated } = useWalker.getState()
      const actor = walkerCast[index]!
      send({
        hud: {
          take: useWalkTake.getState(),
          actor: t(actor.label) + ' · ' + Math.round(actor.height * 100) + ' cm',
          follow,
          seated: seated && useEditor.getState().firstPersonMovementMode !== 'drone',
          interact: useFirstPersonHud.getState().interact,
          drone: useEditor.getState().firstPersonMovementMode === 'drone',
        },
      })
    }
    function leave() {
      if (local && lastPose) finishPhoneWalkthrough(lastPose)
      local = false
      lastPose = undefined
      if (!remote) return
      remote = false
      sendPad({ type: 'stop' })
      useEditor.getState().setFirstPersonMode(false)
    }
    const unsub = [
      useWalker.subscribe(hud),
      useWalkTake.subscribe(hud),
      useFirstPersonHud.subscribe(hud),
      useEditor.subscribe((state, prev) => {
        if (remote && state.firstPersonMovementMode !== prev.firstPersonMovementMode) hud()
        if (remote && !state.isFirstPersonMode && prev.isFirstPersonMode) {
          remote = false
          send({ menu: true })
          setStatus('connected')
        }
      }),
    ]
    function receive({ data }: MessageEvent<string>) {
      if (typeof data !== 'string' || data.startsWith('rtc:') || data.startsWith('film:')) return
      if (data === 'connected') {
        restart((value) => value + 1)
        setStatus(remote ? 'remote' : 'connected')
        if (remote) hud()
        else if (startView) {
          send({ auto: startView })
          startView = undefined
        }
        return
      }
      if (data === 'waiting') {
        sendPad({ type: 'stop' })
        setStatus('waiting')
        return
      }
      if (data === 'disconnected') {
        leave()
        setError('手机已断开，请关闭后重新配对')
        return
      }
      let msg
      try {
        msg = JSON.parse(data.startsWith('ios:') ? data.slice(4) : data)
      } catch {
        return
      }
      if (!msg || typeof msg !== 'object') return
      if (msg.installRequest === true && !remote) {
        setInstallNote('手机申请安装「栎庭漫游」')
      } else if (data.startsWith('ios:') && msg.phones) {
        // Only the Mac listener supplies installation targets.
        if (Array.isArray(msg.phones))
          setPhones(
            msg.phones.filter(
              (d: unknown) =>
                d &&
                typeof d === 'object' &&
                'id' in d &&
                typeof d.id === 'string' &&
                'name' in d &&
                typeof d.name === 'string',
            ),
          )
      } else if (data.startsWith('ios:') && typeof msg.installed === 'string') {
        setInstallNote(msg.installed)
        setPhones(undefined)
      } else if (local && isWalkthroughPose(msg.pose)) {
        lastPose = msg.pose
      } else if (msg.mode === 'resume-local') {
        local = true
        setStatus('local')
      } else if (msg.mode === 'menu') {
        if (onPair) closeRef.current()
        leave()
        setStatus('connected')
      } else if (msg.mode === 'local') {
        leave()
        local = true
        const { nodes, rootNodeIds, collections, materials, installedPlugins } = useScene.getState()
        send({
          graph: { nodes, rootNodeIds, collections, materials, installedPlugins },
          view: currentWalkthroughView(),
        })
        setStatus('local')
      } else if (msg.mode === 'walk' || msg.mode === 'drone') {
        const editor = useEditor.getState()
        useWalker.setState({ follow: msg.mode === 'walk' && msg.follow === true })
        editor.setFirstPersonMovementMode(msg.mode)
        if (!editor.isFirstPersonMode) editor.setFirstPersonMode(true)
        remote = true
        setStatus('remote')
        hud()
      } else if (remote && typeof msg.take === 'string') {
        takeCommand(msg.take)
      } else if (remote && isPadInput(msg)) sendPad(msg)
    }
    async function start() {
      const response = await fetch('/api/phone', {
        method: 'POST',
        headers: { 'x-phone-session': 'start' },
      })
      const data = await response.json()
      if (disposed) return
      if (!response.ok) {
        setError(data.error || '请在主机上连接手机')
        return
      }
      ws = new WebSocket(data.socket)
      setSocket(ws)
      ws.onopen = () => {
        setUrl(data.url)
        onPair?.(data.url)
      }
      ws.onmessage = receive
      ws.onclose = () => {
        if (!disposed) {
          leave()
          setError((old) => old || '连接已结束，请关闭后重新配对')
        }
      }
    }
    if (['localhost', '127.0.0.1'].includes(location.hostname))
      start().catch(() => {
        if (!disposed) setError('连接失败，请检查局域网权限')
      })
    else setError('请在电脑上用 localhost 打开项目后配对')
    return () => {
      disposed = true
      for (const off of unsub) off()
      leave()
      ws?.close()
    }
  }, [t, onPair, initialView])
  useEffect(() => {
    if (error && onPair) {
      onPair('')
      onClose()
    }
  }, [error, onPair, onClose])
  if (socket && !error && status === 'remote')
    return <WalkthroughMirror key={epoch} socket={socket} source />
  if (socket && !error && status === 'waiting')
    return (
      <div className="fixed top-5 left-1/2 z-[100] flex -translate-x-1/2 items-center gap-4 rounded-xl bg-black/80 px-4 py-2 text-sm text-white">
        等待手机自动重连…
        <button className="rounded-lg bg-white/15 p-2" type="button" onClick={onClose}>
          结束
        </button>
      </div>
    )
  if (socket && !error && status === 'local')
    return (
      <Dialog
        open
        onOpenChange={(open) => {
          if (!open) onClose()
        }}
      >
        <DialogContent
          showCloseButton={false}
          className="dark h-dvh w-screen max-w-none overflow-hidden rounded-none border-none bg-black p-0 sm:max-w-none"
        >
          <DialogTitle className="sr-only">手机漫游</DialogTitle>
          <DialogDescription className="sr-only">正在显示手机上的三维画面</DialogDescription>
          <WalkthroughMirror key={epoch} socket={socket} source={false} />
          <button
            type="button"
            className="absolute top-3 left-3 rounded-lg bg-black/60 px-3 py-2 text-sm text-white"
            onClick={onClose}
          >
            断开连接
          </button>
        </DialogContent>
      </Dialog>
    )
  if (onPair && !error)
    return (
      <div className="fixed inset-0 z-[120] grid place-content-center bg-zinc-950 text-white">
        正在连接手机…
        <button type="button" className="mt-4 rounded-lg bg-white/15 p-2" onClick={onClose}>
          结束漫游
        </button>
      </div>
    )
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      <DialogContent className="dark max-h-[90dvh] overflow-auto text-foreground sm:max-w-sm">
        <DialogTitle>连接手机</DialogTitle>
        <DialogDescription>
          {error ||
            (status === 'pair'
              ? '手机和电脑连入同一可信 Wi-Fi，用手机浏览器扫码。'
              : '已连接，在手机点「开始」即可同步电脑画面。')}
        </DialogDescription>
        {!error && status === 'connected' && installNote && (
          <div className="grid gap-2 text-sm">
            <p>{installNote}</p>
            {phones && (
              <>
                <p className="text-muted-foreground">
                  只选你确认的手机。将使用本机 Apple 开发账号签名，可能注册设备和 App
                  标识。开发签名到期可在此重装。
                </p>
                {phones.length === 0 && <p>请用数据线连接手机，信任 Mac，在 Xcode 中完成配对。</p>}
                {phones.map((d) => (
                  <button
                    key={d.id}
                    type="button"
                    disabled={!d.enabled}
                    className="rounded-lg bg-primary px-3 py-2 text-primary-foreground disabled:opacity-50"
                    onClick={() => {
                      setPhones(undefined)
                      setInstallNote('正在签名安装，请保持手机解锁…')
                      socket?.send('ios:install:' + d.id)
                    }}
                  >
                    {d.enabled ? '确认安装到' : '需开启开发者模式'} {d.name}
                  </button>
                ))}
              </>
            )}
            {!installNote.startsWith('正在') && (
              <div className="flex gap-3">
                <button
                  type="button"
                  className="rounded-lg bg-muted px-3 py-2"
                  onClick={() => {
                    setPhones(undefined)
                    socket?.send('ios:list')
                  }}
                >
                  {phones ? '刷新设备' : '选择 iPhone'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setInstallNote('')
                    setPhones(undefined)
                  }}
                >
                  关闭
                </button>
              </div>
            )}
          </div>
        )}
        {!error &&
          (status === 'pair' ? (
            url ? (
              <>
                <div className="mx-auto rounded-lg bg-white p-4">
                  <QRCodeSVG size={192} value={url} />
                </div>
                <p className="text-center text-muted-foreground text-xs">
                  3 分钟内有效，仅限一台手机
                  {url.startsWith('http:') ? ' · iPhone 可用「栎庭漫游」扫码启用陀螺仪' : ''}
                </p>
                <button
                  type="button"
                  data-pair-url={url}
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(url)
                      setCopied(true)
                    } catch {
                      window.prompt('复制配对链接', url)
                    }
                  }}
                  className="rounded-lg bg-muted py-2.5 text-sm"
                >
                  {copied ? '已复制' : '复制配对链接'}
                </button>
              </>
            ) : (
              <p>正在生成二维码…</p>
            )
          ) : (
            <button type="button" className="rounded-lg bg-muted py-2.5 text-sm" onClick={onClose}>
              断开连接
            </button>
          ))}
      </DialogContent>
    </Dialog>
  )
}

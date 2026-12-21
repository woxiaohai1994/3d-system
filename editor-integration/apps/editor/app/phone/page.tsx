'use client'

import type {
  PadInput,
  SceneGraph,
  TakeStatus,
  WalkthroughInteract,
  WalkthroughView,
} from '@pascal-app/editor'
import {
  canUseFullscreen,
  enterFullscreen,
  motionBridge,
  standalone,
  TouchControls,
  useWalker,
} from '@pascal-app/editor/phone'
import { Drone, Eye, Monitor, Smartphone, UserRound } from 'lucide-react'
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { PhoneTake } from '@/components/phone-take'
import { WalkthroughMirror } from '@/components/walkthrough-mirror'
import { connectPad } from './link'

type Hud = {
  take: TakeStatus
  actor: string
  drone: boolean
  seated: boolean
  follow: boolean
  interact: WalkthroughInteract
}
export type Mode = 'drone' | 'walk' | 'third'

const loadScene = () => import('./local-scene')
const LocalScene = lazy(loadScene)

export default function Phone() {
  const haptics = useWalker((s) => s.haptics)
  const [connection, setConnection] = useState<WebSocket>()
  const [homeHint, setHomeHint] = useState(false)
  const [state, setState] = useState<'loading' | 'ready' | 'retry' | 'closed' | 'replaced'>(
    'loading',
  )
  const liveScene = useRef(false)
  const [library, setLibrary] = useState(false)
  const [native, setNative] = useState(false)
  const [offer, setOffer] = useState<{ handoff: string; mac: boolean; android: boolean }>()
  const [install, setInstall] = useState('')
  const [dismissed, dismiss] = useState(false)
  const [local, setLocal] = useState(false)
  const [mode, setMode] = useState<Mode>('walk')
  const [scene, setScene] = useState<{ graph: SceneGraph; view: WalkthroughView | null }>()
  const [hud, setHud] = useState<Hud>()
  const [pending, setPending] = useState(false)
  const send = useCallback(
    (msg: PadInput | { take: string } | { mode: string; follow?: boolean }) => {
      const ws = connection
      if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg))
    },
    [connection],
  )
  const reset = useCallback(() => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {})
    liveScene.current = false
    setScene(undefined)
    setHud(undefined)
    setPending(false)
  }, [])
  const menu = useCallback(() => {
    reset()
    send({ mode: 'menu' })
    if (library) motionBridge()?.postMessage('exit')
  }, [send, reset, library])
  useEffect(() => {
    const app = standalone()
    const bridge = !!motionBridge()
    setNative(bridge)
    setHomeHint(!app && !canUseFullscreen())
    const android = /Android/.test(navigator.userAgent)
    const mobileBrowser = (android || /iPhone/.test(navigator.userAgent)) && !bridge
    let socket: WebSocket | undefined
    return connectPad(
      app,
      (ws) => {
        useWalker.setState({ reconnecting: false })
        socket = ws
        setConnection(ws)
        setState('ready')
        if (liveScene.current) ws.send(JSON.stringify({ mode: 'resume-local' }))
        if (mobileBrowser) ws.send('ticket')
      },
      (data) => {
        const msg = JSON.parse(data)
        if (msg.auto) {
          setLibrary(true)
          setMode(msg.auto)
          setPending(true)
          socket?.send(
            JSON.stringify({
              mode: msg.auto === 'drone' ? 'drone' : 'walk',
              follow: msg.auto === 'third',
            }),
          )
          return
        }
        if (msg.handoff) {
          setOffer({ ...msg, android })
          return
        }
        if (msg.installNote) {
          setInstall(msg.installNote)
          return
        }
        if (msg.menu) return reset()
        if (msg.graph) {
          liveScene.current = true
          setScene({ graph: msg.graph, view: msg.view })
        }
        if (msg.hud) setHud(msg.hud)
        setPending(false)
      },
      (next) => {
        useWalker.setState({ reconnecting: next === 'retry' })
        if (next !== 'retry') reset()
        setState(next)
        setPending(false)
      },
    )
  }, [reset])
  useEffect(() => {
    if (!offer || dismissed || scene || hud || !connection) return
    const refresh = () => {
      if (connection.readyState === WebSocket.OPEN) connection.send('ticket')
    }
    const id = setInterval(refresh, 120000)
    return () => clearInterval(id)
  }, [offer, dismissed, scene, hud, connection])
  const retry = (
    <div
      role="status"
      className="fixed inset-0 z-[120] grid place-items-center bg-black/60 text-white"
    >
      正在自动重连…
    </div>
  )
  const exitApp = native && (
    <button
      type="button"
      className="min-h-11 text-sm text-zinc-300"
      onClick={() => motionBridge()?.postMessage('exit')}
    >
      {library ? '返回项目列表' : '重新扫码'}
    </button>
  )
  if (scene && connection)
    return (
      <Suspense
        fallback={
          <div className="grid h-dvh place-items-center bg-zinc-950 text-white">
            正在加载三维场景…
          </div>
        }
      >
        {state === 'retry' && retry}
        <LocalScene mode={mode} {...scene} onExit={menu} socket={connection} />
      </Suspense>
    )
  return (
    <main className="phone-safe dark relative grid h-dvh w-full place-items-center overflow-auto bg-zinc-950 text-zinc-100">
      {state !== 'ready' && !hud ? (
        state === 'retry' ? (
          retry
        ) : (
          <div className="grid place-items-center gap-4 px-6 text-center">
            <p>
              {state === 'closed'
                ? '已断开，请在电脑上重新配对'
                : state === 'replaced'
                  ? '已切换到其他控制端'
                  : '正在连接电脑…'}
            </p>
            {exitApp}
          </div>
        )
      ) : hud ? (
        <>
          {state === 'retry' && retry}
          {connection && <WalkthroughMirror source={false} socket={connection} />}
          <TouchControls {...hud} send={send} onExit={menu} />
          {connection && (
            <PhoneTake command={(take) => send({ take })} status={hud.take} follow={hud.follow} />
          )}
        </>
      ) : (
        <div
          className={
            'flex w-full max-w-sm flex-col gap-4 p-4 [@media(max-height:480px)]:gap-2 [@media(max-height:480px)]:py-1 ' +
            (offer && !dismissed ? 'with-install' : '')
          }
        >
          <h1 className="text-xl font-semibold [@media(max-height:480px)]:hidden">场景漫游</h1>
          {offer && !dismissed && (
            <section className="grid gap-2 rounded-xl bg-zinc-900 p-3 text-sm">
              <strong>用「栎庭漫游」开启陀螺仪</strong>
              <p className="text-zinc-300">
                全屏操作，转动手机就能取景。
                {offer.android
                  ? '下载安装后回到这里打开。'
                  : offer.mac
                    ? '首次安装需在 Mac 确认。'
                    : '开发版需在 Mac 上用 Xcode 安装。'}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <a
                  className="grid min-h-11 place-items-center rounded-lg bg-white px-3 text-black"
                  href={
                    offer.android
                      ? 'intent://connect?url=' +
                        encodeURIComponent(offer.handoff) +
                        '#Intent;scheme=oakroam;package=studio.oakstage.roam;end'
                      : 'oakroam://connect?url=' + encodeURIComponent(offer.handoff)
                  }
                >
                  打开 App
                </a>
                {offer.android ? (
                  <a
                    href="/oak-roam.apk"
                    download="oak-roam.apk"
                    className="grid min-h-11 place-items-center"
                  >
                    下载安卓包
                  </a>
                ) : (
                  offer.mac && (
                    <button
                      type="button"
                      className="min-h-11"
                      onClick={() => {
                        if (connection?.readyState === WebSocket.OPEN) {
                          connection.send(JSON.stringify({ installRequest: true }))
                          setInstall('请在 Mac 选择手机并确认安装。保持手机解锁。')
                        }
                      }}
                    >
                      申请安装
                    </button>
                  )
                )}
                <button
                  type="button"
                  className="ml-auto min-h-11 text-zinc-300"
                  onClick={() => dismiss(true)}
                >
                  用浏览器
                </button>
              </div>
              {install && <p role="status">{install}</p>}
            </section>
          )}
          <div className="grid grid-cols-2 gap-2">
            {[false, true].map((device) => {
              const Icon = device ? Smartphone : Monitor
              return (
                <button
                  type="button"
                  key={String(device)}
                  aria-pressed={local === device}
                  disabled={pending}
                  className="flex min-h-14 items-center justify-center gap-2 rounded-xl border border-zinc-700 aria-pressed:border-white aria-pressed:bg-zinc-800"
                  onClick={() => {
                    setLocal(device)
                    if (device) void loadScene().catch(() => {})
                  }}
                >
                  <Icon size={18} />
                  {device ? '手机渲染' : '电脑渲染'}
                </button>
              )
            })}
          </div>
          <p className="text-sm text-zinc-300">
            {local
              ? '手机下载场景并运行，电脑同步看。'
              : '手机同步看画面、控制镜头，无需下载模型。'}
          </p>
          <div className="grid grid-cols-3 gap-1 rounded-xl bg-zinc-900 p-1">
            {(['walk', 'third', 'drone'] as const).map((m) => {
              const Icon = m === 'drone' ? Drone : m === 'third' ? UserRound : Eye
              return (
                <button
                  key={m}
                  type="button"
                  className="flex min-h-11 items-center justify-center gap-1 rounded-lg text-sm aria-pressed:bg-zinc-700"
                  disabled={pending}
                  aria-pressed={mode === m}
                  onClick={() => setMode(m)}
                >
                  <Icon className="max-[420px]:hidden" size={16} />
                  {m === 'drone' ? '无人机视角' : m === 'third' ? '第三人称' : '第一人称'}
                </button>
              )
            })}
          </div>
          {(native || typeof navigator.vibrate === 'function') && (
            <label className="flex min-h-9 items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={haptics}
                onChange={(event) => useWalker.setState({ haptics: event.target.checked })}
                className="size-5 accent-white"
              />
              可交互时轻振
            </label>
          )}
          <button
            type="button"
            className="min-h-12 rounded-xl bg-white font-medium text-black"
            disabled={pending}
            onClick={() => {
              // Must run inside the tap, before the scene or socket response arrives.
              void enterFullscreen().catch(() => {})
              setPending(true)
              send({
                mode: local ? 'local' : mode === 'drone' ? 'drone' : 'walk',
                follow: mode === 'third',
              })
            }}
          >
            {pending ? '正在打开…' : '开始'}
          </button>
          {exitApp}
          {homeHint && (!offer || dismissed) && !/Android/.test(navigator.userAgent) && (
            <p className="text-sm leading-relaxed text-zinc-300">
              iPhone 全屏可在 Safari 点「分享」→「添加到主屏幕」，开启「作为网页 App
              打开」，从新图标进入本次配对。
            </p>
          )}
        </div>
      )}
    </main>
  )
}

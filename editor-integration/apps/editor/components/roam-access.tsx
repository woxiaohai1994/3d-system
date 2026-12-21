'use client'
import { useEffect, useState } from 'react'

export function RoamAccess() {
  const [pending, setPending] = useState<{ requests: string[]; socket: WebSocket }>()
  useEffect(() => {
    if (!['localhost', '127.0.0.1'].includes(location.hostname) || location.port !== '3002') return
    let socket: WebSocket
    let timer: number
    function open() {
      socket = new WebSocket('ws://127.0.0.1:3003/desk')
      socket.onmessage = (event) =>
        setPending({ requests: JSON.parse(event.data).requests, socket })
      socket.onclose = () => {
        setPending(undefined)
        timer = window.setTimeout(open, 10000)
      }
    }
    open()
    return () => {
      window.clearTimeout(timer)
      socket.onclose = null
      socket.close()
    }
  }, [])
  const code = pending?.requests[0]
  if (!pending || !code) return null
  return (
    <aside className="fixed right-5 bottom-5 z-[9999] grid max-w-xs gap-3 rounded-2xl border bg-background p-5 text-foreground shadow-xl">
      <b>允许这台手机访问项目？</b>
      <span className="text-2xl tracking-widest">{code}</span>
      <p className="text-sm text-muted-foreground">
        请核对手机上的数字。允许后，手机可在 90 天内浏览已保存的项目，并在此电脑打开漫游。
      </p>
      <div className="flex items-center justify-between">
        <button type="button" className="p-2" onClick={() => pending.socket.send('deny:' + code)}>
          拒绝
        </button>
        <button
          type="button"
          className="rounded-lg bg-primary px-4 py-2 text-primary-foreground"
          onClick={() => pending.socket.send('accept:' + code)}
        >
          允许并记住
        </button>
      </div>
    </aside>
  )
}

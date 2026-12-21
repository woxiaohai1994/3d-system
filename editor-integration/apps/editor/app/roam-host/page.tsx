'use client'

import { Editor, type SceneGraph } from '@pascal-app/editor'
import { useCallback, useEffect, useState } from 'react'
import { PhoneSession } from '@/components/phone-session'
import { ProjectEnvironment } from '@/components/project-environment'
import { upgradeHomes } from '@/lib/backlot/edit'

type Request = { id: string; key: string; view: 'walk' | 'third' | 'drone' }
type Job = Request & { socket: WebSocket; graph: SceneGraph }

function Screen({ job, done }: { job: Job; done: () => void }) {
  const [ready, setReady] = useState(false)
  const load = useCallback(async () => upgradeHomes(job.graph), [job])
  const loaded = useCallback((loading: boolean) => {
    if (!loading) setReady(true)
  }, [])
  const pair = useCallback(
    (url: string) => {
      if (job.socket.readyState === 1)
        job.socket.send(JSON.stringify({ key: job.key, url, error: !url }))
    },
    [job],
  )
  return (
    <div className="relative h-dvh w-full">
      <ProjectEnvironment />
      <Editor
        layoutVersion="v2"
        isVersionPreviewMode
        disablePostFx
        onLoad={load}
        onLoaderChange={loaded}
      />
      {ready && <PhoneSession onClose={done} onPair={pair} initialView={job.view} />}
    </div>
  )
}

export default function RoamHost() {
  const [job, setJob] = useState<Job>()
  const [status, setStatus] = useState('正在连接手机…')
  useEffect(() => {
    const key = location.hash.slice(1)
    if (!/^[\w-]{32}$/.test(key)) return
    let socket: WebSocket | undefined
    let active = ''
    const timer = setTimeout(() => {
      const ws = new WebSocket('ws://127.0.0.1:' + (Number(location.port) + 1) + '/render/' + key)
      socket = ws
      ws.onmessage = async (e) => {
        const msg = JSON.parse(e.data)
        setJob(undefined)
        if (msg.stop) {
          active = ''
          setStatus('已结束漫游')
          return
        }
        const request: Request = msg
        active = request.key
        setStatus('正在打开项目…')
        try {
          const response = await fetch('/api/scenes/' + encodeURIComponent(request.id), {
            cache: 'no-store',
          })
          if (!response.ok) throw Error()
          const { graph, name } = await response.json()
          if (active !== request.key || ws.readyState !== 1) return
          document.title = name + ' · 手机漫游'
          setJob({ ...request, graph, socket: ws })
        } catch {
          if (active !== request.key || ws.readyState !== 1) return
          ws.send(JSON.stringify({ key: request.key, error: true }))
          setStatus('项目加载失败，请在手机上重新选择')
        }
      }
      ws.onclose = () => {
        setJob(undefined)
        setStatus('已断开，可关闭此窗口')
      }
    }, 0)
    return () => {
      clearTimeout(timer)
      socket?.close()
    }
  }, [])
  const done = useCallback(() => {
    if (job?.socket.readyState === 1) job.socket.send(JSON.stringify({ released: job.key }))
    setJob(undefined)
    setStatus('请在手机上选择项目')
  }, [job])
  if (job) return <Screen key={job.key} job={job} done={done} />
  return <main className="grid h-dvh place-content-center bg-zinc-950 text-zinc-100">{status}</main>
}

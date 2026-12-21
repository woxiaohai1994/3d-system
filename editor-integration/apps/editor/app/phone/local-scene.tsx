'use client'

import {
  currentWalkthroughView,
  Editor,
  type SceneGraph,
  takeCommand,
  useEditor,
  useViewer,
  useWalker,
  useWalkTake,
  type WalkthroughView,
} from '@pascal-app/editor'
import { useCallback, useEffect, useRef } from 'react'
import { phoneWriter } from '@/components/phone-film'
import { PhoneTake } from '@/components/phone-take'
import { ProjectEnvironment } from '@/components/project-environment'
import { WalkthroughMirror } from '@/components/walkthrough-mirror'
import { ClientBootstrap } from '../client-bootstrap'
import type { Mode } from './page'

function LocalTake({ socket }: { socket: WebSocket }) {
  const status = useWalkTake()
  const follow = useWalker((s) => s.follow)
  return (
    <PhoneTake
      status={status}
      follow={follow}
      command={(take) => takeCommand(take, (format) => phoneWriter(socket, format))}
    />
  )
}

export default function LocalScene({
  socket,
  graph,
  view,
  mode,
  onExit,
}: {
  socket: WebSocket
  graph: SceneGraph
  view: WalkthroughView | null
  mode: Mode
  onExit: () => void
}) {
  const active = useEditor((s) => s.isFirstPersonMode)
  const load = useCallback(async () => graph, [graph])
  const started = useRef(false)
  const ready = useCallback(
    (loading: boolean) => {
      if (loading || started.current) return
      started.current = true
      const editor = useEditor.getState()
      if (view) useViewer.getState().setCameraMode(view.projection)
      useWalker.setState({ follow: mode === 'third', entryView: view })
      editor.setFirstPersonMovementMode(mode === 'drone' ? 'drone' : 'walk')
      editor.setFirstPersonMode(true)
    },
    [mode, view],
  )
  useEffect(() => {
    if (!active) return
    let last = ''
    const report = () => {
      if (socket.readyState !== WebSocket.OPEN || useWalkTake.getState().phase === 'exporting')
        return
      const lens = currentWalkthroughView()
      if (!lens) return
      const message = JSON.stringify({ pose: { position: lens.position, rotation: lens.rotation } })
      if (message !== last) socket.send(message)
      last = message
    }
    // Keep a recent shot for a desktop disconnect, and send the exact last one on exit.
    const interval = window.setInterval(report, 150)
    const unsubscribe = useEditor.subscribe((s, prev) => {
      if (!s.isFirstPersonMode && prev.isFirstPersonMode) {
        report()
        onExit()
      }
    })
    return () => {
      window.clearInterval(interval)
      unsubscribe()
    }
  }, [active, onExit, socket])
  return (
    <ClientBootstrap enableDevDiagnostics={false}>
      <div className="relative h-dvh w-full">
        <ProjectEnvironment />
        <Editor
          layoutVersion="v2"
          isVersionPreviewMode
          disablePostFx
          onLoad={load}
          onLoaderChange={ready}
        />
        {active && (
          <>
            <WalkthroughMirror source socket={socket} />
            <LocalTake socket={socket} />
          </>
        )}
      </div>
    </ClientBootstrap>
  )
}

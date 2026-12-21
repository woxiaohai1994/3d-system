'use client'

import { useEffect, useRef, useState } from 'react'
import { adaptStream } from './stream-quality'

// Only the active walkthrough canvas is shared. No display, microphone or camera
// permission, external signalling server or second simulation on the receiving end.
export function WalkthroughMirror({ socket, source }: { socket: WebSocket; source: boolean }) {
  const video = useRef<HTMLVideoElement>(null)
  const [status, setStatus] = useState('正在同步画面…')
  useEffect(() => {
    const player = video.current
    let stopAdapt: (() => void) | undefined
    let recovery: number | undefined
    let stream: MediaStream | undefined
    let disposed = false
    let offering = false
    let frame = 0
    const send = (msg: object) => {
      if (!disposed && socket.readyState === WebSocket.OPEN)
        socket.send('rtc:' + JSON.stringify(msg))
    }
    const fail = () => {
      if (!disposed) setStatus('画面同步失败，请退出漫游后重试')
    }
    if (typeof RTCPeerConnection === 'undefined') {
      send({ failed: true })
      fail()
      return
    }
    const reportFailure = () => {
      send({ failed: true })
      fail()
    }
    const peer = new RTCPeerConnection({ iceServers: [] })
    const timeout = window.setTimeout(fail, 15000)
    function recover() {
      // The phone owns socket retries. Re-pair both peer connections together.
      if (!disposed && location.pathname === '/phone' && socket.readyState === WebSocket.OPEN)
        socket.close()
    }
    const ready = () => {
      clearTimeout(recovery)
      clearTimeout(timeout)
      setStatus('')
    }
    player?.addEventListener('playing', ready)
    peer.onconnectionstatechange = () => {
      if (peer.connectionState === 'failed') {
        fail()
        recover()
      }
      if (peer.connectionState === 'disconnected') {
        setStatus('正在恢复画面…')
        clearTimeout(recovery)
        recovery = window.setTimeout(recover, 3000)
      }
      if (peer.connectionState === 'connected' && (source || player?.readyState)) ready()
    }
    peer.ontrack = ({ streams }) => {
      if (player && streams[0]) player.srcObject = streams[0]
    }
    // Send the description immediately. ICE discovery overlaps negotiation.
    const early: RTCIceCandidateInit[] = []
    peer.onicecandidate = ({ candidate }) => {
      if (candidate) send({ candidate: candidate.toJSON() })
    }
    async function addCandidate(candidate: RTCIceCandidateInit) {
      // Some Wi-Fi networks and emulators cannot resolve .local names.
      // The phone already knows the desktop's LAN address from pairing.
      const parts = candidate.candidate?.split(' ')
      if (location.pathname === '/phone' && parts?.[4]?.endsWith('.local') && parts[7] === 'host') {
        parts[4] = location.hostname
        await peer.addIceCandidate({ ...candidate, candidate: parts.join(' ') }).catch(() => {})
      }
      await peer.addIceCandidate(candidate)
    }
    async function offer() {
      const canvas = document.querySelector<HTMLCanvasElement>(
        '[data-pascal-viewer-3d] canvas[data-engine]',
      )
      if (!canvas?.width) {
        frame = requestAnimationFrame(() => void offer().catch(reportFailure))
        return
      }
      stream = canvas.captureStream(60)
      for (const track of stream.getVideoTracks()) {
        // Canvas input defaults to aggressive downscaling even on a local link.
        track.contentHint = 'detail'
        stopAdapt = adaptStream(peer.addTrack(track, stream), canvas)
      }
      await peer.setLocalDescription(await peer.createOffer())
      send({ description: peer.localDescription })
    }
    async function receive({ data }: MessageEvent) {
      if (typeof data !== 'string' || !data.startsWith('rtc:')) return
      const msg = JSON.parse(data.slice(4))
      if (msg.failed) fail()
      else if (!source && msg.hello) send({ ready: true })
      else if (source && msg.ready && !offering) {
        offering = true
        await offer()
      } else if (msg.candidate) {
        if (!peer.remoteDescription) early.push(msg.candidate)
        else await addCandidate(msg.candidate)
      } else if (msg.description?.type === (source ? 'answer' : 'offer')) {
        await peer.setRemoteDescription(msg.description)
        for (const candidate of early.splice(0)) await addCandidate(candidate)
        if (!source) {
          await peer.setLocalDescription(await peer.createAnswer())
          send({ description: peer.localDescription })
        }
      }
    }
    const listener = (event: MessageEvent) => void receive(event).catch(reportFailure)
    socket.addEventListener('message', listener)
    send(source ? { hello: true } : { ready: true })
    return () => {
      disposed = true
      stopAdapt?.()
      clearTimeout(recovery)
      player?.removeEventListener('playing', ready)
      clearTimeout(timeout)
      cancelAnimationFrame(frame)
      socket.removeEventListener('message', listener)
      peer.close()
      for (const track of stream?.getTracks() ?? []) track.stop()
      if (player) player.srcObject = null
    }
  }, [source, socket])
  if (source) return null
  return (
    <>
      <video
        ref={video}
        muted
        autoPlay
        playsInline
        className="pointer-events-none absolute inset-0 size-full bg-black object-contain"
        onWaiting={() => setStatus('正在同步画面…')}
      />
      {status && (
        <p className="pointer-events-none absolute inset-x-0 top-1/3 text-center text-sm text-white">
          {status}
        </p>
      )}
    </>
  )
}

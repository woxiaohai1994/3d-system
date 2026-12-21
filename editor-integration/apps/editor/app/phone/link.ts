// Keep the same session id across socket retries, but never across independent tabs.
export function connectPad(
  app: boolean,
  onOpen: (socket: WebSocket) => void,
  onData: (data: string) => void,
  onLost: (state: 'retry' | 'closed' | 'replaced') => void,
) {
  const id = Array.from(crypto.getRandomValues(new Uint8Array(12)), (n) =>
    n.toString(16).padStart(2, '0'),
  ).join('')
  const url =
    (location.protocol === 'https:' ? 'wss://' : 'ws://') +
    location.host +
    (app ? '/pad/app' : '/pad') +
    '?session=' +
    id
  let socket: WebSocket | undefined
  let timer = 0
  let attempts = 0
  let stopped = false
  let last = 0
  let deadline = Date.now() + 60000
  function lost(ws: WebSocket, replaced = false) {
    if (socket !== ws || stopped) return
    socket = undefined
    ws.close()
    if (replaced || Date.now() >= deadline) {
      stopped = true
      onLost(replaced ? 'replaced' : 'closed')
      return
    }
    onLost('retry')
    timer = window.setTimeout(open, Math.min(3000, 200 * 2 ** attempts++))
  }
  function open() {
    if (stopped || socket) return
    window.clearTimeout(timer)
    last = Date.now()
    const ws = new WebSocket(url)
    socket = ws
    ws.onopen = () => {
      if (ws !== socket) return
      attempts = 0
      deadline = Date.now() + 60000
      last = Date.now()
      onOpen(ws)
    }
    ws.onmessage = ({ data }) => {
      if (ws !== socket || typeof data !== 'string') return
      last = Date.now()
      if (data !== 'pong' && !data.startsWith('rtc:') && !data.startsWith('film:')) onData(data)
    }
    ws.onclose = (e) => {
      if (ws === socket && ws.readyState === WebSocket.CLOSED && attempts === 0)
        deadline = Date.now() + 60000
      lost(ws, e.code === 4001)
    }
  }
  const check = () => {
    if (stopped || document.hidden) return
    if (!socket) {
      open()
      return
    }
    if (Date.now() - last > 9500) {
      if (socket.readyState === WebSocket.OPEN) deadline = Date.now() + 60000
      lost(socket)
    } else if (socket.readyState === WebSocket.OPEN) socket.send('ping')
  }
  const heartbeat = window.setInterval(() => {
    if (socket) check()
  }, 3000)
  document.addEventListener('visibilitychange', check)
  window.addEventListener('online', check)
  // React probes effects in development. Never claim the session during that probe.
  timer = window.setTimeout(open, 0)
  return () => {
    stopped = true
    window.clearInterval(heartbeat)
    clearTimeout(timer)
    document.removeEventListener('visibilitychange', check)
    window.removeEventListener('online', check)
    socket?.close()
  }
}

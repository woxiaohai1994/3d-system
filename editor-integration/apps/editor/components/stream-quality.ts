// Two bad windows lower the ceiling. Six clean ones restore a single step
// so a marginal link doesn't keep switching resolution.
export function streamQuality() {
  let tier = 0
  let bad = 0
  let good = 0
  return (loss: number, rtt: number, limited: boolean) => {
    const congested = limited || loss > 0.04 || rtt > 0.18
    bad = congested ? bad + 1 : 0
    good = !limited && loss < 0.01 && rtt < 0.09 ? good + 1 : 0
    if (bad >= 2 || good >= 6) {
      tier = Math.max(0, Math.min(2, tier + (bad >= 2 ? 1 : -1)))
      bad = good = 0
    }
    return tier
  }
}

const limits = [
  { edge: 1920, maxFramerate: 60, maxBitrate: 9000000 },
  { edge: 1152, maxFramerate: 45, maxBitrate: 3600000 },
  { edge: 768, maxFramerate: 30, maxBitrate: 1500000 },
]

export function adaptStream(sender: RTCRtpSender, canvas: HTMLCanvasElement) {
  const estimate = streamQuality()
  let previous = ''
  let busy = false
  let closed = false
  const update = async () => {
    if (busy || closed) return
    busy = true
    try {
      const stats = await sender.getStats()
      let loss = 0,
        rtt = 0,
        limited = false,
        active = false
      stats.forEach((s) => {
        if (s.type === 'remote-inbound-rtp') {
          loss = s.fractionLost ?? 0
          rtt = s.roundTripTime ?? 0
        }
        if (s.type === 'outbound-rtp' && s.framesEncoded) {
          active = true
          limited = ['cpu', 'bandwidth'].includes(s.qualityLimitationReason)
        }
      })
      if (!active || closed) return
      const tier = estimate(loss, rtt, limited)
      const { edge, maxFramerate, maxBitrate } = limits[tier]!
      const scaleResolutionDownBy = Math.max(1, Math.max(canvas.width, canvas.height) / edge)
      const key = [tier, scaleResolutionDownBy].join('/')
      if (previous === key) return
      const params = sender.getParameters()
      if (!params.encodings?.[0]) return
      Object.assign(params.encodings[0], { scaleResolutionDownBy, maxBitrate, maxFramerate })
      await sender.setParameters(params)
      previous = key
    } catch {
      // Older WebKit versions may expose read-only encodings. Keep native RTC adaptation.
      clearInterval(id)
    } finally {
      busy = false
    }
  }
  const id = setInterval(update, 1500)
  return () => {
    closed = true
    clearInterval(id)
  }
}

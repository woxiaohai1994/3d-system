import { MathUtils } from 'three'

// Edge overlay = a screen-space ink pass (see `ink-edges.ts`), driven by this
// mode. `off`/`soft`/`strong` map to ink intensity in the post-processing pass.
export type EdgeMode = 'off' | 'soft' | 'strong'

function lumaOf(background: string): number {
  const hex = background.replace('#', '')
  const r = Number.parseInt(hex.slice(0, 2), 16) / 255
  const g = Number.parseInt(hex.slice(2, 4), 16) / 255
  const b = Number.parseInt(hex.slice(4, 6), 16) / 255
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

export function edgeStyleFor(background: string, sunHeight?: number) {
  // Sky lighting already shades every leaf. A pale outline on each
  // depth discontinuity turns dense grass into a grey sheet after sunset.
  if (sunHeight !== undefined) {
    // Fade through twilight using the sun direction, independent of the
    // editor backdrop (which may still be easing toward another theme).
    return { color: '#1a1d24', opacityScale: MathUtils.smoothstep(sunHeight, -0.2, 0.1) }
  }
  if (lumaOf(background) > 0.5) return { color: '#1a1d24', opacityScale: 1 }

  // Preserve the contrasting line style of standalone dark editing themes.
  const hex = background.replace('#', '')
  let out = '#'
  for (let i = 0; i < 3; i++) {
    const c = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16) / 255
    out += Math.round((c + (1 - c) * 0.42) * 255)
      .toString(16)
      .padStart(2, '0')
  }
  return { color: out, opacityScale: 0.7 }
}

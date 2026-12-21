/*!
 * Oak35 browser port of selected WS2812FX 1.4.7 patterns.
 * https://github.com/kitesurfer1404/WS2812FX/tree/6dfa94eedf2503d0e5cd4c8860c8db77cea46182/src
 * Derived from modes.cpp and modes_funcs.cpp. Virtual strips use a palette-preserving
 * brightness envelope, a continuous clock, and repeatable virtual twinkle groups.
 * The MIT License (MIT)
 *
 * Copyright (c) 2016 Harm Aldick
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */
import { DataTexture, FloatType, RedFormat, type Scene } from 'three'
import { attribute, int, ivec2, texture } from 'three/tsl'
import type { SceneLook } from '../../lib/scene-look'

export const phases = 12
const slots = phases * 64
export const steadySlot = slots

export function lampSlot(strand: string, index: number, station: number) {
  let seed = 2166136261
  for (let i = 0; i < strand.length; i++) seed = Math.imul(seed ^ strand.charCodeAt(i), 16777619)
  return (Math.imul(seed ^ index, 0x9e3779b1) >>> 26) * phases + (station % phases)
}

// The folded WS2812FX ramp holds the low end before accelerating.
const breath: number[] = []
for (let i = 15; i <= 497; i += 2) {
  const l = i > 255 ? 511 - i : i
  const ms =
    l === 15
      ? 970
      : l <= 25
        ? 38
        : l <= 50
          ? 36
          : l <= 75
            ? 28
            : l <= 100
              ? 20
              : l <= 125
                ? 14
                : l <= 150
                  ? 11
                  : 10
  for (let j = 0; j < ms; j++) breath.push(l / 255)
}
function sparkTable() {
  const sparks = new Float32Array(slots * 256)
  let seed = 530154
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
  for (let t = 0; t < 256; t++)
    for (let g = 0; g < slots; g += phases) {
      for (let trial = 0; trial < 3; trial++) {
        if (random() >= 1 / 3) continue
        const id = g + Math.floor(random() * phases)
        for (let j = 0; j < 19; j++) {
          const k = ((t + j) % 256) * slots + id
          sparks[k] = Math.max(sparks[k]!, 0.74 ** j)
        }
      }
    }
  return sparks
}
let sparks: Float32Array | undefined
export function levelAt(mode: SceneLook['effect'], time: number, id: number) {
  const i = id % phases
  switch (mode) {
    case 'blink':
      return Math.floor(time / 0.8) % 2 === 0 ? 1 : 0
    case 'breath':
      return breath[Math.floor(time * 1000) % breath.length]!
    case 'alternate':
      return (Math.floor(time / 0.8) + i) % 2 === 0 ? 1 : 0.018
    case 'chase':
      return (11 - i + Math.floor(time / 0.4)) % 3 === 0 ? 1 : 0.015
    case 'wave':
      return 0.06 + 0.94 * (0.5 + 0.5 * Math.sin(2 * Math.PI * (i / phases - time / 2.4)))
    case 'scan':
      return Math.abs(i - 11 * (1 - Math.abs((time % 3.2) / 1.6 - 1))) < 1.55 ? 1 : 0.055
    case 'twinkle': {
      sparks ??= sparkTable()
      const frame = (time * 16) / 2.4,
        tick = Math.floor(frame)
      return 0.135 + 0.865 * sparks[(tick % 256) * slots + id]! * 0.74 ** (frame - tick)
    }
    default:
      return 1
  }
}

// One clock and one binding per scene, shared by all cameras, receiver materials and instances.
export class ProductProgram {
  readonly levels = new Float32Array(slots + 1).fill(1)
  readonly map = new DataTexture(this.levels, slots + 1, 1, RedFormat, FloatType)
  readonly node = texture(this.map)
  readonly multiplier = this.node.load(ivec2(int(attribute<'float'>('lampSlot', 'float')), 0)).x
  private last = 0
  private elapsed = 0
  private mode: SceneLook['effect'] = 'original'
  private speed = 1
  private gain = 1
  private sampled = false
  revision = 0
  constructor() {
    this.map.needsUpdate = true
  }
  advance(now: number, look: SceneLook, playback: number | null) {
    const gain = look.products ? look.brightness ** 2 : 0
    const leavingTwinkle = this.mode === 'twinkle' && look.effect !== 'twinkle'
    const switched = this.mode !== look.effect
    if (switched) this.elapsed = 0
    else if (!this.sampled && playback === null)
      this.elapsed += Math.max(0, now - this.last) * this.speed
    this.last = now
    this.speed = look.speed
    this.sampled = playback !== null
    const t = playback === null ? this.elapsed : playback * look.speed
    if (
      !switched &&
      this.gain === gain &&
      (!gain || look.effect === 'original' || look.effect === 'steady')
    )
      return false
    this.mode = look.effect
    this.gain = gain
    const n = look.effect === 'twinkle' ? slots : phases
    let changed = false
    for (let i = 0; i < n; i++) {
      const v = Math.fround((gain * Math.round(levelAt(look.effect, t, i) ** 2 * 255)) / 255)
      if (this.levels[i] !== v) {
        this.levels[i] = v
        changed = true
      }
    }
    if (!changed && !leavingTwinkle) return false
    if (n === phases) for (let i = phases; i < slots; i++) this.levels[i] = this.levels[i % phases]!
    this.map.needsUpdate = true
    this.revision++
    return true
  }
}
const programs = new WeakMap<Scene, ProductProgram>()
export function productProgram(scene: Scene) {
  let p = programs.get(scene)
  if (!p) {
    p = new ProductProgram()
    programs.set(scene, p)
  }
  return p
}

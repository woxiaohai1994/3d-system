import { Color, UnsignedByteType } from 'three'
import { bloom } from 'three/addons/tsl/display/BloomNode.js'
import { gaussianBlur } from 'three/addons/tsl/display/GaussianBlurNode.js'
import {
  emissive,
  mix,
  mrt,
  normalView,
  output,
  saturation,
  screenSize,
  screenUV,
  smoothstep,
  uniform,
  vec2,
  vec3,
  vec4,
} from 'three/tsl'
import type { Node, PassNode } from 'three/webgpu'
import type { SceneAtmosphereSource } from '../components/viewer/scene-atmosphere'
import useViewer, { sceneLightsEnabled } from '../store/use-viewer'
import { createOutdoorLight } from './outdoor-light'
import { duskAmount, getSceneLook } from './scene-look'
import { packNormalToRGB } from './tsl-compat'

// Signed curvature cancels planar slopes. Reject large depth jumps (silhouettes)
// and the far horizon. No noise, history, or separate occlusion/denoise targets.
export function contactShading(depth: ReturnType<PassNode['getTextureNode']>, rgb: Node<'vec3'>) {
  const center = depth.sample(screenUV).r
  const px = vec2(4, 4).div(screenSize)
  const scale = center.oneMinus().pow(2).add(0.000002)
  const pair = (step: Node<'vec2'>) => {
    const a = depth.sample(screenUV.add(step)).r
    const b = depth.sample(screenUV.sub(step)).r
    const bend = center.mul(2).sub(a).sub(b).div(scale)
    return smoothstep(0.04, 0.65, bend).mul(smoothstep(1.5, 5, bend).oneMinus())
  }
  const shade = pair(vec2(px.x, 0))
    .add(pair(vec2(0, px.y)))
    .mul(0.13)
  return rgb.mul(shade.mul(smoothstep(0.9994, 0.9998, center).oneMinus()).oneMinus())
}

function grade(rgb: Node<'vec3'>) {
  return saturation(rgb.max(0).div(0.18).pow(vec3(1.05)).mul(0.18), 1.12)
}

// Both camera paths consume the same linear, pre-tone-mapping radiance.
export function createAtmosphereComposite() {
  const dusk = uniform(0),
    shadowLift = uniform(0),
    zenith = uniform(new Color()),
    horizon = uniform(new Color()),
    outdoor = uniform(0),
    softGain = uniform(0),
    lensGain = uniform(0)
  const sampleOutdoor = createOutdoorLight()
  // Three keys its render context and material builders by MRT identity. All
  // lenses here write the same layout, but keep their own textures and glow.
  const peak = emissive.r.max(emissive.g).max(emissive.b)
  const emission = vec4(emissive.div(peak.add(1)), 1)
  const attachments = mrt({ output, emission, normal: packNormalToRGB(normalView) })
  let supported = true
  return {
    update(sky: SceneAtmosphereSource | null, theme: string) {
      dusk.value = duskAmount(sky?.sunDirection.y ?? (theme === 'night' ? -1 : 1))
      const rain = sky?.precipitation?.rain ?? 0
      const snow = sky?.precipitation?.snow ?? 0
      const viewer = useViewer.getState()
      // Dark albedos need help at the ACES toe. White clay already reflects
      // most incident light, so lifting its midtones erases the shadows.
      shadowLift.value = sky && viewer.textures ? dusk.value * (0.17 + 0.06 * snow) : 0
      const look = getSceneLook()
      const amount = sceneLightsEnabled(viewer) ? look.halo : 0
      const light = sky && sampleOutdoor(sky)
      outdoor.value = light ? 1 : 0
      if (light) {
        zenith.value.copy(light.zenith)
        horizon.value.copy(light.horizon)
      }
      const mode = look.glow === 2 && !supported ? 1 : look.glow
      softGain.value =
        mode === 1 ? amount * (0.09 + 0.27 * dusk.value + 0.24 * rain + 0.12 * snow) : 0
      lensGain.value =
        mode === 2 ? amount * (1 - 0.72 * (light?.day ?? 1 - dusk.value) + 0.18 * rain) : 0
    },
    attach(scene: PassNode) {
      scene.setMRT(attachments)
      // All downstream consumers sample resolved color, emission and normals.
      // Keep multisampled depth for outlines, but do not store four redundant
      // copies of each color attachment after the hardware resolve.
      if ('storeMultisampledColorBuffer' in scene.renderTarget) {
        scene.renderTarget.storeMultisampledColorBuffer = false
      }
      const source = scene.getTextureNode('emission')
      const normal = scene.getTextureNode('normal')
      scene.getTexture('emission').type = UnsignedByteType
      scene.getTexture('normal').type = UnsignedByteType
      const soft = gaussianBlur(source, 1, 3, { resolutionScale: 0.5 })
      const hdr = scene.getTextureNode('output').rgb
      const hi = hdr.r.max(hdr.g).max(hdr.b)
      const highlights = hdr.mul(hi.sub(1.24).max(0).div(hi.max(0.001))).div(hi.mul(0.055).add(1))
      const lens = bloom(vec4(highlights, 1), 0.5, 0.12, 0)
      // Zeroing the composite alone would still run all twelve pyramid passes.
      const blur = soft.updateBefore.bind(soft),
        diffuse = lens.updateBefore.bind(lens)
      soft.updateBefore = (frame) => {
        const backend = frame.renderer!.backend as { isWebGPUBackend?: boolean }
        supported = !!backend.isWebGPUBackend
        if (softGain.value > 0) return blur(frame)
      }
      lens.updateBefore = (frame) => {
        if (supported && lensGain.value > 0) return diffuse(frame)
      }
      const glow = {
        soft,
        lens,
        dispose() {
          // A bypassed pass still binds a 1×1 sampler. Three registers the
          // render-target cleanup only after its first draw. Release either path.
          const near = soft.getTextureNode().value
          // Three r186 exposes getTextureNode(), @types still calls it getTexture().
          const far = (lens as unknown as Pick<typeof soft, 'getTextureNode'>).getTextureNode()
            .value
          soft.dispose()
          lens.dispose()
          near.dispose()
          far.dispose()
        },
      }
      return { glow, normal }
    },
    halo(glow: { soft: ReturnType<typeof gaussianBlur>; lens: ReturnType<typeof bloom> }) {
      const color = glow.lens.rgb
      const amber = smoothstep(0.42, 0.9, color.r.sub(color.b).div(color.r.max(0.001)))
      const radiance = color.mul(lensGain).mul(mix(vec3(1), vec3(1.17, 1.03, 0.57), amber))
      return glow.soft
        .getTextureNode()
        .rgb.mul(softGain)
        .add(radiance.div(radiance.mul(0.23).add(1)))
    },
    surface(rgb: Node<'vec3'>) {
      const energy = rgb.max(0)
      const shadows = smoothstep(0.015, 0.35, energy.r.max(energy.g).max(energy.b)).oneMinus()
      const lifted = energy.pow(vec3(0.5)).mul(shadows).mul(shadowLift)
      return grade(energy.add(lifted))
    },
    sky(rgb: Node<'vec3'>, dir: Node<'vec3'>) {
      const gradient = mix(horizon, zenith, smoothstep(-0.08, 0.58, dir.y))
      // Retain the procedural sun, moon, stars, clouds and flashes above the gradient.
      const sky = rgb.mul(0.58).add(gradient.mul(0.78))
      return mix(rgb, sky, outdoor.mul(dusk))
    },
  }
}

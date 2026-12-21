import { Color, MathUtils, Vector3 } from 'three'
import type { SceneAtmosphereSource } from '../components/viewer/scene-atmosphere'

// Oak35 integrates the sky in display RGB, then normalizes the linear
// irradiance. These colours are reused for all receivers and camera paths.
export function createOutdoorLight() {
  const zenith = new Color(),
    horizon = new Color()
  const sky = new Color(),
    ground = new Color()
  const target = new Color()
  const keyDirection = new Vector3()
  const result = { zenith, horizon, sky, ground, keyDirection, skyShare: 0, day: 0, twilight: 0 }
  const band = MathUtils.smoothstep
  return (
    source: Pick<
      SceneAtmosphereSource,
      'sunDirection' | 'precipitation' | 'sunColor' | 'sunIntensity' | 'cloudCoverage'
    >,
    clay = false,
  ) => {
    const z = source.sunDirection.y
    const rain = source.precipitation?.rain ?? 0
    const snow = source.precipitation?.snow ?? 0
    const cover = Math.max(rain, snow, source.cloudCoverage ?? 0.2)
    const day = band(z, -0.18, 0.32)
    const twilight = 1 - band(Math.abs(z), 0.02, 0.35)
    const warmth = twilight * (1 - 0.93 * cover)
    const blue = band(-z, 0.04, 0.155) * (1 - band(-z, 0.24, 0.53)) * (1 - 0.94 * cover)
    const grey = (a: number, b: number) => MathUtils.lerp(a, b, day) * (1 - 0.26 * rain)
    const greyR = grey(0.115, 0.79),
      greyG = grey(0.15, 0.85),
      greyB = grey(0.224, 0.9)
    zenith
      .setRGB(0.018, 0.034, 0.092)
      .lerp(target.setRGB(0.15, 0.41, 0.75), day)
      .lerp(target.setRGB(0.2, 0.21, 0.39), warmth * 0.52)
      .lerp(target.setRGB(0.014, 0.235, 0.58), blue)
      .lerp(target.setRGB(greyR, greyG, greyB).multiplyScalar(0.69), cover * 0.93)
    horizon
      .setRGB(0.09, 0.14, 0.245)
      .lerp(target.setRGB(0.8, 0.9, 0.98), day)
      .lerp(target.setRGB(1, 0.57, 0.34), warmth)
      .lerp(target.setRGB(0.085, 0.465, 0.805), blue)
      .lerp(target.setRGB(greyR, greyG, greyB), cover * 0.83)
    for (const c of [zenith, horizon]) c.setRGB(c.r ** 2.2, c.g ** 2.2, c.b ** 2.2)
    sky.copy(zenith).lerp(horizon, 0.54)
    const luminance = 0.2126 * sky.r + 0.7152 * sky.g + 0.0722 * sky.b
    const diffuse = 1 - 0.29 * cover - 0.25 * rain
    const ev =
      (0.089 + 0.125 * day + 0.082 * blue + 0.067 * band(z, -0.18, 0.06) * twilight) * diffuse
    // White models receive the same sky illuminance without the sky's hue.
    // Do this before ground bounce, leaving the visible sky and local lights alone.
    if (clay) sky.setScalar(ev)
    else
      sky
        .multiplyScalar(1 / Math.max(0.002, luminance))
        .lerp(target.setRGB(1, 1, 1), 0.46 + 0.13 * day)
        .multiplyScalar(ev)
    // Once the sun is down, use its shadow map to approximate occlusion of
    // the upper sky. Bias toward the zenith to avoid grazing, sun-like shadows.
    result.skyShare = band(-z, 0.02, 0.15) * 0.48 * (1 - 0.75 * cover)
    keyDirection.copy(source.sunDirection)
    if (result.skyShare > 0) {
      keyDirection.negate()
      keyDirection.y += 1
      keyDirection.normalize()
    }
    ground
      .copy(sky)
      .lerp(target.setRGB(ev, ev * 0.96, ev * 0.91), 0.49)
      .multiplyScalar(0.34 * (1 - 0.55 * result.skyShare))
      .add(
        target
          .copy(source.sunColor)
          .multiplyScalar(0.135 * Math.max(0, z) * Math.min(1, source.sunIntensity / 3)),
      )
    result.day = day
    result.twilight = twilight
    return result
  }
}

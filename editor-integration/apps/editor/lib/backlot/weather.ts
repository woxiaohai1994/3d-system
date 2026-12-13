import type { Plan } from './catalog'

export const climates = {
  clear: {
    cloudCoverage: 0.36,
    turbidity: 1.85,
    fogStart: 14,
    fogEnd: 270,
    rain: 0,
    snow: 0,
    wind: 0.14,
  },
  cloudy: {
    cloudCoverage: 0.77,
    turbidity: 3.3,
    fogStart: 9,
    fogEnd: 185,
    rain: 0,
    snow: 0,
    wind: 0.32,
  },
  fog: {
    cloudCoverage: 0.93,
    turbidity: 7.2,
    fogStart: 2,
    fogEnd: 64,
    rain: 0,
    snow: 0,
    wind: 0.09,
  },
  rain: {
    cloudCoverage: 0.87,
    turbidity: 5,
    fogStart: 6,
    fogEnd: 148,
    rain: 0.64,
    snow: 0,
    wind: 0.49,
  },
  snow: {
    cloudCoverage: 0.8,
    turbidity: 4,
    fogStart: 6,
    fogEnd: 124,
    rain: 0,
    snow: 0.64,
    wind: 0.17,
  },
} satisfies Record<Plan['weather'], Record<string, number>>

type Sky = Pick<Plan, 'weather' | 'hour'>
export function legacyEnvironment(input: unknown) {
  const sky = input as Sky | undefined
  if (
    !sky ||
    !Object.hasOwn(climates, sky.weather) ||
    !Number.isFinite(sky.hour) ||
    sky.hour < 0 ||
    sky.hour >= 24
  )
    return
  const { rain, snow, wind, ...atmosphere } = climates[sky.weather]
  return {
    sky: {
      ...atmosphere,
      timeOfDay: sky.hour,
      northOffset: 272,
      sunRadius: 0.012,
      moonPhase: 0.86,
    },
    weather: { rain, snow, wind, storm: false },
    visibility: { sky: true, surroundings: false },
  }
}
export function lightingFromSun(height: number) {
  return height < -0.14 ? 'night' : height < 0.1 ? 'sunset' : 'studio'
}

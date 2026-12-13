import type { Channel } from '@xiaohai/pascal-string-lights/groups'

export type { Channel }
export const houses = [
  {
    name: '12 号 · 现代农舍',
    en: '12 · Farmhouse',
    x: 0,
    width: 10,
    depth: 8,
    floors: 2,
    pitch: 32,
    paint: 'preset-softwhite',
  },
  {
    name: '16 号 · 牧场住宅',
    en: '16 · Ranch',
    x: -22,
    width: 12,
    depth: 7.6,
    floors: 1,
    pitch: 21,
    paint: 'preset-sage',
  },
  {
    name: '20 号 · 殖民复兴式',
    en: '20 · Colonial',
    x: 22,
    width: 11,
    depth: 8.6,
    floors: 2,
    pitch: 38,
    paint: 'flooring-rusticbrick',
  },
] as const
export const districts = [
  {
    key: 'maple',
    name: '枫林街',
    en: 'Maple Lane',
    season: 2,
    description: '前院、车道和门廊，适合节日外景。',
    homes: houses,
  },
  {
    key: 'cedar',
    name: '雪松公园路',
    en: 'Cedar Park',
    season: 0,
    description: '街后是公共绿道，配有长椅、木凉亭和串灯。',
    homes: [
      {
        ...houses[0],
        name: '31 号 · 工匠平房',
        en: '31 · Craftsman',
        floors: 1,
        width: 11.4,
        depth: 8.4,
        pitch: 24,
        paint: 'preset-sage',
      },
      {
        ...houses[1],
        name: '27 号 · 林间木屋',
        en: '27 · Woodland Cottage',
        width: 10.6,
        depth: 8.6,
        pitch: 39,
        paint: 'wood-woodplank19',
      },
      {
        ...houses[2],
        name: '35 号 · 四方住宅',
        en: '35 · Foursquare',
        width: 10,
        depth: 9.4,
        pitch: 25,
        paint: 'flooring-rusticbrick',
      },
    ],
  },
  {
    key: 'sunset',
    name: '夕照庭院',
    en: 'Sunset Court',
    season: 1,
    description: '每户带后院泳池、休憩平台和跨庭院爱迪生灯串。',
    homes: [
      {
        ...houses[0],
        name: '8 号 · 陶瓦别墅',
        en: '8 · Tile Villa',
        width: 11.6,
        depth: 9,
        pitch: 19,
        paint: 'preset-softwhite',
      },
      {
        ...houses[1],
        name: '4 号 · 低坡现代宅',
        en: '4 · Midcentury',
        width: 12,
        depth: 8,
        pitch: 11,
        paint: 'preset-charcoal',
      },
      {
        ...houses[2],
        name: '12 号 · 庭院平房',
        en: '12 · Courtyard',
        width: 11.2,
        depth: 8.2,
        pitch: 18,
        floors: 1,
        paint: 'preset-softwhite',
      },
    ],
  },
] as const
export type District = (typeof districts)[number]['key']
export function districtFor(plan: Pick<Plan, 'district'>) {
  return districts.find((d) => d.key === plan.district) ?? districts[0]
}
export function activeLots(plan: Plan) {
  return plan.onlyLot === undefined ? plan.lots.map((_, i) => i) : [plan.onlyLot]
}
export const festivals = ['日常', '圣诞节', '万圣节', '独立日']
export const seasons = ['春', '夏', '秋', '冬']
export const palettes = [
  ['#ffda93'],
  ['#ff3030', '#226cff', '#ffcf27', '#16de69'],
  ['#ff5420', '#a364ff'],
  ['#ff3838', '#fff6eb', '#2970ff'],
  ['#ff2d36', '#1bcd6e'],
]
export type Kind = 'street' | 'oak'
export type Vec = [number, number, number]
export type Lot = {
  festival: number
  palette: number
  shape: 'gable' | 'hip'
  roofFinish?: string
  wash?: number
  washStrength?: number
  washEnabled?: boolean
  washAngle?: number
  paint: string
}
export type Plan = {
  version: 1
  kind: Kind
  district?: District
  onlyLot?: number
  season: number
  hour: number
  snowCover?: number
  weather: 'clear' | 'cloudy' | 'fog' | 'snow' | 'rain'
  lots: Lot[]
}
export function makePlan(kind: Kind, district: District = 'maple'): Plan {
  const street = districtFor({ district: kind === 'street' ? district : 'maple' })
  const villa = street.key === 'sunset'
  return {
    version: 1,
    kind,
    ...(kind === 'street' ? { district: street.key } : {}),
    season: street.season,
    hour: 16,
    weather: 'clear',
    lots: street.homes.slice(0, kind === 'street' ? 3 : 1).map((house, i) => ({
      festival: street.key === 'maple' ? [1, 0, 3][i]! : 0,
      palette: street.key === 'maple' ? [0, 0, 3][i]! : 0,
      wash: 0,
      washStrength: 1,
      roofFinish: villa
        ? i === 1
          ? 'preset-charcoal'
          : 'roof-claytiles'
        : street.key === 'cedar'
          ? i === 1
            ? 'preset-charcoal'
            : 'roof-weatheredshingles'
          : i === 0
            ? 'roof-classicshingles'
            : i === 1
              ? 'roof-weatheredshingles'
              : 'preset-charcoal',
      shape: (villa ? i !== 1 : i === 1) ? 'hip' : 'gable',
      paint: house.paint,
    })),
  }
}
export type Entry = {
  id: string
  type: string
  visible: boolean
  name?: string
  parentId: string | null
  children?: string[]
  metadata: Record<string, unknown>
}
export type Marker = {
  side?: number
  lot?: number
  switchedOff?: boolean
  role?: string
  festival?: number
  channel?: Channel
  shape?: Lot['shape']
}
export function tag(n: Entry) {
  return (n.metadata?.assemblyPart ?? n.metadata?.lighting ?? n.metadata?.maple) as
    | Marker
    | undefined
}
export function readPlan(n: Entry | undefined) {
  const saved = n?.metadata?.backlot as Plan | undefined
  const p = saved && { ...saved, hour: saved.hour ?? 16, weather: saved.weather ?? 'clear' }
  if (
    p?.version !== 1 ||
    !['street', 'oak'].includes(p.kind) ||
    (p.district !== undefined && !districts.some((d) => d.key === p.district)) ||
    (p.onlyLot !== undefined &&
      (p.kind !== 'street' || !Number.isInteger(p.onlyLot) || p.onlyLot < 0 || p.onlyLot > 2)) ||
    !Array.isArray(p.lots) ||
    p.lots.length !== (p.kind === 'oak' ? 1 : 3)
  )
    return
  if (
    (p.snowCover !== undefined &&
      (!Number.isFinite(p.snowCover) || p.snowCover < 0 || p.snowCover > 1)) ||
    !Number.isFinite(p.hour) ||
    p.hour < 0 ||
    p.hour >= 24 ||
    !['clear', 'cloudy', 'fog', 'rain', 'snow'].includes(p.weather) ||
    !seasons[p.season]
  )
    return
  for (const l of p.lots) {
    if (
      !l ||
      !festivals[l.festival] ||
      !palettes[l.palette] ||
      !['gable', 'hip'].includes(l.shape) ||
      typeof l.paint !== 'string'
    )
      return
    if (l.washAngle !== undefined && ![32, 52, 78].includes(l.washAngle)) return
    if (l.washStrength !== undefined && ![0, 1, 2, 4].includes(l.washStrength)) return
  }
  return p
}
export const seasonalLeaves = ['#91ba52', '#619338', '#d37023', '#886248']
export const seasonalLawns = ['preset-sage', 'preset-forest', 'preset-olive', 'preset-tan']

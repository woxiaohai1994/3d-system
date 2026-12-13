import type { Row } from '@xiaohai/pascal-string-lights/wash-settings'
import { type District, districtFor, type Kind, type Vec } from './catalog'
import { beams } from './oak7.json'
export function washRows(kind: Kind, lot: number, hip: boolean, district?: District): Row[] {
  if (kind === 'oak') return beams.filter((row) => row.group !== (hip ? 'LowPeak' : 'LowHip'))
  const house = districtFor({ district }).homes[lot]!,
    d = house.depth,
    w = house.width / 2,
    gx = w + 2.36
  const rows: Row[] = []
  const row = (a: Vec, b: Vec, normal: Vec = [0, 0, 1]) =>
    rows.push({
      a,
      b,
      normal,
      offset: 0.17,
      count: 1 + Math.round(Math.hypot(a[0] - b[0], a[2] - b[2]) / 0.48),
    })
  for (let i = 0; i < house.floors; i++) {
    const top = 3.1 * (i + 1) - (i === 0 ? 0.39 : 0.19)
    row([-w + 0.14, top, 0.09], [w - 0.14, top, 0.09])
    row([-w + 0.14, top, -d - 0.09], [w - 0.14, top, -d - 0.09], [0, 0, -1])
    for (const side of [-1, 1]) {
      const x = (w + 0.09) * side
      row([x, top, -0.14], [x, top, -d + 0.14], [side, 0, 0])
    }
  }
  row([gx - 2, 2.96, 2.59], [gx + 2, 2.96, 2.59])
  return rows
}

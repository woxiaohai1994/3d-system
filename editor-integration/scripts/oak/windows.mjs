import { all, byKey, faces, write, lib } from './geometry.mjs'

// Measure the internal vertical members in the original rectangular frames.
// Full-height mullions define columns. Short ones split only the transom.
const windows = {}
for (const row of all) {
  if (byKey.get(row.key).cat !== 'oak-windows' || row.dimensions[2] > 1) continue
  const tris = await faces(row, true)
  const [width, height] = row.dimensions
  const xs = new Map(),
    ys = new Set()
  for (const t of tris)
    for (const {
      point: [x, y],
    } of t.vs) {
      if (y > 0.16 && y < height - 0.16) ys.add(Math.round(y * 1000))
      if (Math.abs(x) > width / 2 - 0.16) continue
      const key = Math.round(x * 1000)
      xs.set(key, Math.min(xs.get(key) ?? Infinity, y))
    }
  const full = [...xs.values()].filter((y) => y < 0.16).length
  const columns = 1 + full / 2
  const split = xs.size !== full
  if (
    !Number.isInteger(columns) ||
    columns < 2 ||
    columns > 5 ||
    (split && xs.size - full !== columns * 2)
  )
    throw Error(row.key)
  const top = ys.size
    ? Math.round((1 - ((Math.max(...ys) + Math.min(...ys)) / 2000 - 0.06) / (height - 0.145)) * 100)
    : 0
  windows[row.key] = { columns, split, top }
}
write(lib + 'oak-windows.json', windows)
console.log(
  Object.entries(Object.groupBy(Object.values(windows), (r) => JSON.stringify(r))).map(
    ([key, rows]) => [key, rows.length],
  ),
)

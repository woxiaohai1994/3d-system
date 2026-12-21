// Paint addresses regions of the leaf surface. Separate islands need no connecting span.
export const around = 28
const rows = 8
export const cellCount = around * rows
const wrap = (x: number) => (x + around) % around
export function sampleCell(cell: number, random: () => number) {
  return {
    angle: (((cell % around) + random() - 0.5) * 2 * Math.PI) / around,
    height: (Math.floor(cell / around) + random()) / rows,
  }
}

export function dabBush(cells: Set<number>, angle: number, height: number, erase: boolean) {
  if (height < 0 || height > 1) return false
  const column = wrap(Math.round((angle * around) / (2 * Math.PI)))
  const row = Math.min(rows - 1, Math.floor(height * rows))
  for (let v = -1; v <= 1; v++) {
    if (row + v < 0 || row + v >= rows) continue
    for (let u = -1; u <= 1; u++) {
      const index = (row + v) * around + wrap(column + u)
      if (erase) cells.delete(index)
      else cells.add(index)
    }
  }
  return true
}

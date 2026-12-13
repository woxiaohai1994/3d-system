import type { WindowLayout } from '../shared/model-options'

type Grid = [number, number, string, string, number?, boolean?]
const common: Grid[] = [
  [1, 1, '整面玻璃', 'Single pane'],
  [2, 1, '双联窗', 'Two panes'],
  [3, 1, '三联窗', 'Three panes'],
  [2, 2, '十字格', 'Four panes'],
  [3, 2, '六格窗', 'Six panes'],
  [3, 3, '九格窗', 'Nine panes'],
  [4, 1, '四联窗', 'Four wide'],
]
export function windowGrids(layouts: WindowLayout[]) {
  const grids = [...common]
  for (const { columns, top, split } of layouts) {
    const rows = top ? 2 : 1
    if (
      grids.some(
        ([c, r, , , t, s]) =>
          c === columns && r === rows && (t ?? (rows === 1 ? 0 : 50)) === top && !!s === split,
      )
    )
      continue
    const count = ['', '单', '双', '三', '四', '五', '六', '七', '八'][columns] ?? columns
    const zh = count + (split ? '联上格' : top ? '联上亮窗' : '联窗')
    const en = columns + (split ? ' split transoms' : top ? ' transoms' : ' panes')
    const repeated = grids.some((g) => g[2] === zh)
    grids.push([
      columns,
      rows,
      repeated ? `${zh} ${top}%` : zh,
      repeated ? `${en} ${top}%` : en,
      top,
      split,
    ])
  }
  return grids
}

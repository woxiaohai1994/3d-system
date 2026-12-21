import { nodeLevelFrame } from '../procedural-items/query'
import type { AnyNode } from '../schema/types'
import type { Vec3 } from '../procedural-items/recipe'

type Nodes = Readonly<Record<string, AnyNode>>
export type LevelPassage = {
  id: string
  center: Vec3
  along: Vec3
  halfWidth: number
  halfHeight: number
  halfDepth: number
}

const cache = new WeakMap<Nodes, Map<string, LevelPassage[]>>()
/** One list per immutable scene snapshot. A clear opening has the same access area as a door. */
export function levelPassages(nodes: Nodes, levelId: string): readonly LevelPassage[] {
  let levels = cache.get(nodes)
  if (!levels) {
    levels = new Map()
    cache.set(nodes, levels)
  }
  const prior = levels.get(levelId)
  if (prior) return prior
  const openings: LevelPassage[] = []
  for (const door of Object.values(nodes)) {
    if (door.type !== 'door' || !door.visible || !door.parentId) continue
    const host = nodes[door.parentId]
    if (host?.type !== 'wall' || !host.visible || host.parentId !== levelId || !nodes[levelId])
      continue
    const frame = nodeLevelFrame(door.id, nodes)
    openings.push({
      id: door.id,
      center: frame.position,
      along: frame.axes[0],
      halfWidth: door.width / 2,
      halfHeight: door.height / 2,
      halfDepth: Math.max(host.thickness ?? 0.15, door.frameDepth) / 2,
    })
  }
  levels.set(levelId, openings)
  return openings
}

/** The vertical interval is measured in level space, along the direction of gravity. */
export function intersectsPassage(
  passage: LevelPassage,
  top: Vec3,
  bottomY: number,
  reach: number,
  margin = 0,
) {
  const { center, along, halfWidth, halfHeight, halfDepth } = passage
  if (top[1] < center[1] - halfHeight - margin || bottomY > center[1] + halfHeight + margin)
    return false
  const x = top[0] - center[0],
    z = top[2] - center[2]
  return (
    Math.abs(x * along[0] + z * along[2]) <= halfWidth + margin &&
    Math.abs(z * along[0] - x * along[2]) <= halfDepth + reach
  )
}

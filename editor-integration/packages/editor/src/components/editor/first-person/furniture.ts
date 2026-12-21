import { getScaledDimensions, type ItemNode } from '@pascal-app/core'
import { type Object3D, Raycaster, Vector3 } from 'three'

export function itemUse(item: ItemNode) {
  const { asset } = item
  if (!item.visible || item.metadata?.isGhostPreview) return
  if (
    asset.interactive?.effects.length &&
    asset.interactive.controls.some((c) => c.kind === 'toggle')
  )
    return 'switch'
  const description = [asset.id, asset.name, asset.category, ...(asset.functionTags ?? [])].join(
    ' ',
  )
  const [w, h, d] = getScaledDimensions(item).map(Math.abs) as [number, number, number]
  if (
    /桌椅组|桌椅套|椅套|桌椅$|坐垫|凳垫|套装|组合场景|chair.set|cushion|workbench/i.test(
      description,
    )
  )
    return
  if (
    /暖风|壁灯|电器|灯具|台灯|开关|音箱|咖啡机|烤面包机|加湿|风扇|净化|空调|遥控|电视|手机|电脑|lamp|heater|appliance|speaker|toaster|switch|remote|humidifier|oak-(climate|electric|media|lamps)/i.test(
      description,
    )
  )
    return 'press'
  if (asset.attachTo) return
  if (
    /沙发|椅|凳|oak-seats|chair|couch|sofa|bench|stool|loveseat/i.test(description) &&
    w >= 0.28 &&
    w <= 5 &&
    h >= 0.23 &&
    h < 1.8 &&
    d >= 0.25 &&
    d < 2.1
  )
    return 'seat'
  if (
    !item.children.length &&
    !asset.surface &&
    !asset.interactive &&
    Math.max(w, d) <= 0.62 &&
    h <= 0.52 &&
    /杯|礼盒|篮|纸箱|花盆|提灯|玩具|巧克力盒|basket|box|花瓶|酒瓶|水瓶|小摆件|玩偶|苹果|橙子|mug|cup|vase|bottle|apple|teddy|figurine|toy/i.test(
      description,
    )
  )
    return 'pickup'
}

export function gripSize(item: ItemNode) {
  const [w, h, d] = getScaledDimensions(item)
  return { width: Math.max(w, d), height: h, both: Math.max(w, d) > 0.27 || h > 0.44 }
}

export function portable(item: ItemNode) {
  const { width, height } = gripSize(item)
  return (
    !item.asset.attachTo &&
    !item.children.length &&
    !item.asset.surface &&
    !item.asset.interactive &&
    width <= 0.57 &&
    height <= 0.54
  )
}

export type Seat = {
  point: Vector3
  forward: Vector3
  footrest?: Vector3
  lounge?: { point: Vector3; forward: Vector3; sideways: boolean }
}
type Slot = Seat & { back: boolean }
const cache = new WeakMap<Object3D, { item: ItemNode; matrix: number[]; slots: Slot[] }>()

// Root coordinates include the level transform. Probe the actual cushion through
// the model's offset/rotation, so a backrest or the top of a sofa isn't a seat.
export function seatSlots(item: ItemNode, root: Object3D) {
  root.updateWorldMatrix(true, false)
  const previous = cache.get(root)
  if (
    previous?.item === item &&
    root.matrixWorld.elements.every((v, i) => v === previous.matrix[i])
  )
    return previous.slots
  const [width, height, depth] = getScaledDimensions(item)
  const description = [item.asset.name, item.asset.id].join(' ')
  const tall = /stool|凳|吧椅|bar.?chair/i.test(description)
  const limit = tall ? 1.08 : 0.84
  const count = Math.max(
    1,
    Math.min(7, Math.round(width / (/sofa|沙发|couch/i.test(item.asset.name) ? 0.86 : 0.68))),
  )
  const slots: Slot[] = []
  const probe = new Raycaster(new Vector3(), new Vector3(0, -1, 0), 0, height + 0.12)
  probe.layers.enableAll()
  const origin = root.getWorldPosition(new Vector3())
  const forward = new Vector3(0, 0, 1).transformDirection(root.matrixWorld)
  if (Math.abs(forward.y) > 0.05) return slots
  const right = new Vector3(forward.z, 0, -forward.x)
  const mesh = root.children[0]
  if (!mesh) return slots
  mesh.updateWorldMatrix(false, true)
  const samples = Math.max(16, Math.ceil(depth / 0.035))
  const step = depth / samples
  for (let i = 0; i < count; i++) {
    const center = origin.clone().addScaledVector(right, width * ((i + 0.5) / count - 0.5))
    const top = (j: number, x = 0) => {
      probe.ray.origin
        .copy(center)
        .addScaledVector(forward, (j + 0.5) * step - depth / 2)
        .addScaledVector(right, x)
      probe.ray.origin.y += height + 0.08
      const hit = probe.intersectObject(mesh, true)[0]
      return hit ? hit.point.y - origin.y : 0
    }
    const row = Array.from({ length: samples }, (_, j) => top(j))
    // Bridge a narrow seam between two slats, never a hollow seat.
    for (let j = 1; j < samples - 1; j++) {
      if (row[j]! < 0.23 && Math.abs(row[j - 1]! - row[j + 1]!) < 0.03)
        row[j] = (row[j - 1]! + row[j + 1]!) / 2
    }
    let start = 0,
      end = -1
    for (let j = 0; j < samples; j++) {
      const y = row[j]!
      if (y < 0.23 || y > limit) continue
      let k = j
      while (k + 1 < samples && Math.abs(row[k + 1]! - y) < 0.065) k++
      if (k - j > end - start) {
        start = j
        end = k
      }
    }
    if ((end - start + 1) * step < 0.245) continue
    const rear = Math.max(0, ...row.slice(0, start)),
      front = Math.max(0, ...row.slice(end + 1))
    const sign = front > rear ? -1 : 1
    const mid = (start + end) / 2
    const back = Math.max(front, rear) > row[Math.round(mid)]! + 0.09
    // On deep cushions keep knees beyond the front edge. Backless stools
    // are centred so they can be approached from either side.
    const j = back ? mid + sign * Math.max(0, (end - start) / 2 - 0.235 / step) : mid
    const y = row[Math.round(j)]!
    if (
      y < 0.23 ||
      y > limit ||
      [-0.105, 0.105].some((x) => ![j, j - 1, j + 1].some((k) => Math.abs(top(k, x) - y) <= 0.07))
    )
      continue
    const point = center.clone().addScaledVector(forward, (j + 0.5) * step - depth / 2)
    point.y += y
    const direction = forward.clone().multiplyScalar(sign)
    const slot: Slot = { point, forward: direction, back }
    if (y > 0.62 && tall) {
      // Probe below the seat near its leading edge for a rung or ring.
      for (let reach = Math.min(depth / 2 + 0.04, 0.4); reach >= 0.12; reach -= 0.012) {
        probe.ray.origin.copy(point).addScaledVector(direction, reach)
        probe.ray.origin.y -= 0.18
        const stepHit = probe.intersectObject(mesh, true)[0]
        if (stepHit && stepHit.point.y > origin.y + 0.12 && stepHit.point.y < point.y - 0.26) {
          slot.footrest = stepHit.point
          break
        }
      }
    }
    slots.push(slot)
  }
  if (/沙发|sofa|couch/i.test(description) && width >= 1.7 && slots.length >= 2) {
    const left = slots[0]!,
      rightSeat = slots.at(-1)!
    if (
      Math.abs(left.point.y - rightSeat.point.y) < 0.12 &&
      left.forward.dot(rightSeat.forward) > 0.9
    ) {
      const mid = left.point.clone().lerp(rightSeat.point, 0.5)
      for (const slot of slots) {
        const along = right
          .clone()
          .multiplyScalar(slot.point.clone().sub(mid).dot(right) > 0 ? -1 : 1)
        slot.lounge = {
          point: mid.clone().addScaledVector(along, -0.025),
          forward: along,
          sideways: true,
        }
      }
    }
  } else if (/躺椅|lounger|recliner|chaise/i.test(description) && depth >= 0.95) {
    for (const slot of slots)
      slot.lounge = { point: slot.point, forward: slot.forward, sideways: false }
  }
  cache.set(root, { item, matrix: root.matrixWorld.toArray(), slots })
  return slots
}

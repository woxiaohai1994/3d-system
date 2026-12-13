export const ITEM_DOUBLE_CLICK_MS = 350
const CLICK_SLOP_PX = 5

/** Only valid drops reach this point. Moving away confirms a single click
 * immediately, so the preview never follows the pointer past its drop point. */
export function createItemDropClicks() {
  type Point = { clientX: number; clientY: number; pointerId?: number }
  let pending: { point: Point; place: (copy: boolean) => void } | null = null
  let lastStamp: { point: Point; time: number } | null = null
  let timer: ReturnType<typeof setTimeout> | undefined
  let copying = false

  const cancel = () => {
    clearTimeout(timer)
    pending = null
    lastStamp = null
  }
  const finish = (copy: boolean) => {
    const click = pending
    cancel()
    if (click) click.place(copy)
  }
  const near = (a: Point, b: Point) =>
    (a.pointerId === undefined || b.pointerId === undefined || a.pointerId === b.pointerId) &&
    Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) <= CLICK_SLOP_PX

  return {
    get copying() {
      return copying
    },
    click(event: MouseEvent & { pointerId?: number }, place: (copy: boolean) => void) {
      if (copying) {
        const now = performance.now()
        if (
          lastStamp &&
          now - lastStamp.time <= ITEM_DOUBLE_CLICK_MS &&
          near(lastStamp.point, event)
        ) {
          lastStamp = null
          return
        }
        lastStamp = { point: event, time: now }
        place(true)
        return
      }
      if (pending) {
        if (near(pending.point, event)) {
          copying = true
          finish(true)
        } else {
          finish(false)
        }
        return
      }
      pending = { point: event, place }
      timer = setTimeout(() => finish(false), ITEM_DOUBLE_CLICK_MS)
    },
    move(event: PointerEvent) {
      if (lastStamp && !near(lastStamp.point, event)) lastStamp = null
      if (pending && !near(pending.point, event)) finish(false)
    },
    cancel,
  }
}

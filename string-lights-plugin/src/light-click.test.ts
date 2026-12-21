import 'three'
import { expect, test } from 'bun:test'
import { captureLightClick } from './light-click'

function gesture() {
  const view = new EventTarget()
  const canvas = Object.assign(view, {
    ownerDocument: { defaultView: view },
  }) as unknown as HTMLCanvasElement
  const send = (type: string, pointerId = 1, button = 0) => {
    const event = Object.assign(new Event(type, { cancelable: true }), { pointerId, button })
    view.dispatchEvent(event)
    return event.defaultPrevented
  }
  return { canvas, send }
}

test('one release finishes the lights without selecting the wall behind the restored view', () => {
  const { canvas, send } = gesture()
  const log: string[] = []
  captureLightClick(canvas, 1, (accepted) => log.push(accepted ? 'roof' : 'cancel'))
  canvas.addEventListener('pointerup', () => log.push('wall'))
  expect(log).toEqual([])
  expect(send('pointerup')).toBe(true)
  expect(send('click')).toBe(true)
  expect(log).toEqual(['roof'])
  send('pointerdown')
  expect(send('pointerup')).toBe(false)
  expect(send('click')).toBe(false)
  expect(log).toEqual(['roof', 'wall'])
})

test('a different pointer or camera button cannot finish and a cancelled press never installs', () => {
  for (const end of ['pointercancel', 'blur', 'unmount']) {
    const { canvas, send } = gesture()
    const accepted: boolean[] = []
    const dispose = captureLightClick(canvas, 1, (result) => accepted.push(result))
    expect(send('pointerup', 2)).toBe(false)
    expect(send('pointerup', 1, 2)).toBe(false)
    send('pointercancel', 2)
    expect(accepted).toEqual([])
    if (end === 'unmount') dispose()
    else send(end)
    expect(send('pointerup')).toBe(false)
    expect(send('click')).toBe(false)
    expect(accepted).toEqual(end === 'unmount' ? [] : [false])
  }
})

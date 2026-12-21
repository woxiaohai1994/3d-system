import { emitter, type NodeEvent, useScene } from '@pascal-app/core'
import { useViewer } from '@pascal-app/viewer'
import { Matrix3, Vector3 } from 'three'

// Only retain the native click that belongs to this selection, never a pointer trail.
type Contact = {
  host: NodeEvent['node']
  point: NodeEvent['position']
  faceIndex?: number
  normal?: NodeEvent['normal']
  object?: import('three').Object3D
  towardEye?: Vector3
}
let last: Contact | undefined

export function observeHostClicks() {
  function click(e: NodeEvent) {
    const host = useScene.getState().nodes[e.node.id]
    if (!host) return
    const direction = e.nativeEvent?.ray?.direction
    last = {
      host,
      object: e.nativeEvent?.object ?? e.object,
      point: [...e.position],
      faceIndex: e.faceIndex,
      normal:
        e.normal && e.object?.matrixWorld
          ? new Vector3(...e.normal)
              .applyNormalMatrix(new Matrix3().getNormalMatrix(e.object.matrixWorld))
              .toArray()
          : undefined,
      towardEye: direction?.clone().negate(),
    }
  }
  emitter.on('node:click', click)
  const unsubscribe = useViewer.subscribe(({ selection }, previous) => {
    if (selection.selectedIds === previous.selection.selectedIds || !last) return
    if (selection.selectedIds.length !== 1 || selection.selectedIds[0] !== last.host.id)
      last = undefined
  })
  return () => {
    emitter.off('node:click', click)
    unsubscribe()
    last = undefined
  }
}

export function selectedContact(host: NodeEvent['node']) {
  if (last?.host === host && useViewer.getState().selection.selectedIds[0] === host.id) return last
}

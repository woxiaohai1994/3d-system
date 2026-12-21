type MotionBridge = { postMessage: (command: 'start' | 'stop' | 'exit' | 'pulse') => void }
const android: MotionBridge = {
  postMessage(command) {
    const port = (window as Window & { oakMotionPort?: MessagePort }).oakMotionPort
    if (port) port.postMessage(command)
    else if (command === 'start') window.dispatchEvent(new Event('oakUnavailable'))
  },
}
export function motionBridge() {
  if (navigator.userAgent.includes('OakRoamAndroid/')) return android
  return (window as Window & { webkit?: { messageHandlers?: { oakMotion?: MotionBridge } } }).webkit
    ?.messageHandlers?.oakMotion
}

// Opening a door changes its verb and briefly moves it out of the ray.
export function interactionPulse() {
  let last = ''
  let lost = -Infinity
  let fired = -Infinity
  return (target: string, now: number) => {
    if (!target) {
      if (last && lost === Infinity) lost = now
      return false
    }
    const entering = target !== last || now - lost > 650
    last = target
    lost = Infinity
    if (!entering || now - fired < 450) return false
    fired = now
    return true
  }
}

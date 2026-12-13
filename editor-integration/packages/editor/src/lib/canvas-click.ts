// Mesh clicks are emitted on pointerup. The grid receives the browser's click
// afterwards, potentially after React has already mounted the next tool.
const handledReleases = new WeakSet<Event>()

type CanvasEvent = Event | { nativeEvent: Event }

export function claimCanvasRelease(event: CanvasEvent) {
  const release = 'nativeEvent' in event ? event.nativeEvent : event
  if (release.type === 'pointerup') handledReleases.add(release)
}

export function isCanvasReleaseClaimed(event: CanvasEvent) {
  return handledReleases.has('nativeEvent' in event ? event.nativeEvent : event)
}

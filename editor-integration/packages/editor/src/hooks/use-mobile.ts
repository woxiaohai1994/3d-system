import * as React from 'react'

const MOBILE_QUERY =
  '(max-width: 767px), (pointer: coarse) and (max-width: 1024px) and (max-height: 600px)'

const subscribe = (callback: () => void): (() => void) => {
  const mql = window.matchMedia(MOBILE_QUERY)
  mql.addEventListener('change', callback)
  return () => mql.removeEventListener('change', callback)
}

const getClientSnapshot = (): boolean => window.matchMedia(MOBILE_QUERY).matches

// Server can't know the viewport — assume desktop. React's useSyncExternalStore
// reconciles the SSR / client snapshots without a hydration mismatch warning.
const getServerSnapshot = (): boolean => false

export function useIsMobile(): boolean {
  return React.useSyncExternalStore(subscribe, getClientSnapshot, getServerSnapshot)
}

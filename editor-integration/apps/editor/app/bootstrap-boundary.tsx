'use client'

import { useSelectedLayoutSegment } from 'next/navigation'
import { lazy, type ReactNode, Suspense } from 'react'

import { RoamAccess } from '@/components/roam-access'

const Runtime = lazy(async () => ({
  default: (await import('./client-bootstrap')).ClientBootstrap,
}))

export function ClientBootstrap(props: { children: ReactNode; enableDevDiagnostics: boolean }) {
  // The phone loads the node registry only if it becomes the renderer.
  const segment = useSelectedLayoutSegment()
  if (segment === 'phone') return props.children
  return (
    <Suspense fallback={null}>
      <Runtime {...props} />
      {segment !== 'roam-host' && <RoamAccess />}
    </Suspense>
  )
}

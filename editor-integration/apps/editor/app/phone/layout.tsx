import './phone.css'
import type { Metadata, Viewport } from 'next'
import type { ReactNode } from 'react'

export const metadata: Metadata = {
  title: '场景漫游',
  manifest: '/phone.webmanifest',
  appleWebApp: { capable: true, title: '场景漫游', statusBarStyle: 'black-translucent' },
  icons: { apple: '/icons/camera.png' },
}
export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#09090b',
}

export default function PhoneLayout({ children }: { children: ReactNode }) {
  return children
}

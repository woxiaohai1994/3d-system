'use client'

import { emitter, useScene } from '@pascal-app/core'
import { Editor, subscribeCameraPose, useEditor, useViewer } from '@pascal-app/editor'
import { AIPreview2D, AIPreview3D } from '@pascal-app/editor/ai/host'
import { PLUGIN_ID } from '@xiaohai/pascal-string-lights/schema'
import { Bot, Hammer, House, Layers, Package, Settings } from 'lucide-react'
import { type ComponentProps, lazy, useEffect, useState } from 'react'
import { AIPanel } from '@/components/ai-panel'
import { BuildTab } from '@/components/build-tab'
import { SceneLibrary } from '@/components/scene-library'
import {
  CommunityViewerToolbarLeft,
  CommunityViewerToolbarRight,
} from '@/components/viewer-toolbar'
import { PhoneSession } from './phone-session'
import { ProjectEnvironment } from './project-environment'
import { RoomLens, VisitProvider } from './room-visit'

const SIDEBAR_TABS = [
  {
    id: 'site',
    label: 'Scene',
    component: () => null,
    mobileDefaultSnap: 0.5,
    mobileIcon: <Layers className="h-5 w-5" />,
    icon: <Layers className="h-6 w-6" strokeWidth={1.75} />,
  },
  {
    id: 'build',
    label: 'Build',
    component: BuildTab,
    mobileDefaultSnap: 0.5,
    mobileIcon: <Hammer className="h-5 w-5" />,
    icon: <Hammer className="h-6 w-6" strokeWidth={1.75} />,
  },
  {
    id: 'items',
    label: '模型库',
    component: SceneLibrary,
    mobileDefaultSnap: 0.5,
    mobileIcon: <Package className="h-5 w-5" />,
    icon: <Package className="h-6 w-6" strokeWidth={1.75} />,
  },
  {
    id: 'ai',
    label: 'AI Assistant',
    component: AIPanel,
    mobileDefaultSnap: 0.8,
    mobileIcon: <Bot className="h-5 w-5" />,
    icon: <Bot className="h-6 w-6" strokeWidth={1.75} />,
  },
  {
    id: 'settings',
    label: 'Settings',
    component: () => null,
    mobileDefaultSnap: 0.5,
    mobileIcon: <Settings className="h-5 w-5" />,
    icon: <Settings className="h-6 w-6" strokeWidth={1.75} />,
  },
]

const courtyardTabs = [
  ...SIDEBAR_TABS.slice(0, 1),
  {
    id: 'courtyard',
    label: '住宅组合',
    component: lazy(() => import('./courtyard-panel')),
    mobileDefaultSnap: 0.5,
    mobileIcon: <House className="h-5 w-5" />,
    icon: <House className="h-6 w-6" strokeWidth={1.75} />,
  },
  ...SIDEBAR_TABS.slice(1),
]

export function EditorShell(props: ComponentProps<typeof Editor>) {
  const courtyard = useScene((s) =>
    s.rootNodeIds.some((id) => s.nodes[id]?.metadata?.courtyard === true),
  )
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const compare = courtyard && params.get('library') === 'courtyard'
    if (compare) useEditor.getState().setActiveSidebarPanel('courtyard')
    // One-shot handoff links. Never infer a camera from the scene or change the lens.
    const parts = params.get('shot')?.split(',') ?? []
    const [x = 0, y = 0, z = 0, tx = 0, ty = 0, tz = 0] = parts.map(Number)
    const shot =
      parts.length === 6 &&
      parts.every((v) => v.trim() && Math.abs(Number(v)) <= 1000) &&
      Math.hypot(x - tx, y - ty, z - tz) > 0.1
    const street = params.get('view') === 'street'
    if (!shot && !(compare && (street || params.get('view') === 'both'))) return
    // Explicit comparison link only. Wait for the viewer to publish its first pose.
    let frame = 0
    const stop = subscribeCameraPose(({ projection }) => {
      if (frame) return
      frame = requestAnimationFrame(() => {
        stop()
        if (shot) {
          if (params.get('lights') === '1') {
            useEditor.getState().setActiveSidebarPanel(`${PLUGIN_ID}:panel`)
            useViewer.getState().setModelAppearance('materials')
            useViewer.getState().setShading('rendered')
          }
          emitter.emit('camera-controls:apply-pose', {
            projection,
            position: [x, y, z],
            target: [tx, ty, tz],
          })
          return
        }
        emitter.emit('camera-controls:apply-pose', {
          projection,
          position: street ? [-4.2, 4.7, 39] : [0, 9.5, 39],
          target: street ? [0, 3.96, 4] : [0, 2, 2],
          viewWidth: street ? 25 : 40,
        })
      })
    })
    return () => {
      stop()
      cancelAnimationFrame(frame)
    }
  }, [courtyard])
  const [phone, setPhone] = useState(false)
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('library') === 'assemblies')
      useEditor.getState().setActiveSidebarPanel('items')
  }, [])
  return (
    <VisitProvider>
      <ProjectEnvironment />
      <Editor
        {...props}
        viewerSceneSlot={
          <>
            <AIPreview3D />
            <RoomLens />
          </>
        }
        floorplanSceneSlot={<AIPreview2D />}
        layoutVersion="v2"
        sidebarTabs={courtyard ? courtyardTabs : SIDEBAR_TABS}
        viewerToolbarLeft={<CommunityViewerToolbarLeft />}
        viewerToolbarRight={<CommunityViewerToolbarRight onPhone={() => setPhone(true)} />}
      />
      {phone && <PhoneSession onClose={() => setPhone(false)} />}
    </VisitProvider>
  )
}

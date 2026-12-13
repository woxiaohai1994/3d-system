'use client'

import { Editor, useEditor } from '@pascal-app/editor'
import { AIPreview2D, AIPreview3D } from '@pascal-app/editor/ai/host'
import { Bot, Hammer, Layers, Package, Settings } from 'lucide-react'
import { type ComponentProps, useEffect } from 'react'
import { AIPanel } from '@/components/ai-panel'
import { BuildTab } from '@/components/build-tab'
import { SceneLibrary } from '@/components/scene-library'
import {
  CommunityViewerToolbarLeft,
  CommunityViewerToolbarRight,
} from '@/components/viewer-toolbar'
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

export function EditorShell(props: ComponentProps<typeof Editor>) {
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
        sidebarTabs={SIDEBAR_TABS}
        viewerToolbarLeft={<CommunityViewerToolbarLeft />}
        viewerToolbarRight={<CommunityViewerToolbarRight />}
      />
    </VisitProvider>
  )
}

'use client'
import { AIProvider } from '@/components/ai-panel'
import { EditorShell } from '@/components/editor-shell'

const PROJECT_ID = 'local-editor'
export default function Home() {
  return (
    <AIProvider key={PROJECT_ID} projectId={PROJECT_ID}>
      <div className="relative h-screen w-screen">
        <EditorShell projectId={PROJECT_ID} />
      </div>
    </AIProvider>
  )
}

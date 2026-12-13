'use client'
import { useEditor } from '@pascal-app/editor'
import { lazy, Suspense, useState } from 'react'
import { ModelLibraryPanel } from './model-library-panel'
import { useVisit } from './room-visit'

const Assemblies = lazy(() => import('./assembly-library'))
export function SceneLibrary() {
  const [selected, setTab] = useState(() =>
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('library') === 'assemblies'
      ? 1
      : 0,
  )
  const { look } = useVisit()
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div
        className="flex shrink-0 gap-1 border-b border-border p-2"
        role="group"
        aria-label="模型库分类"
      >
        {['单件模型', '组合资产'].map((title, i) => (
          <button
            type="button"
            key={title}
            aria-pressed={selected === i}
            className="flex-1 whitespace-nowrap rounded-md px-1 py-2 font-medium text-xs text-muted-foreground hover:bg-accent aria-pressed:bg-accent aria-pressed:text-foreground"
            onClick={() => {
              if (selected === i) return
              look(null)
              const editor = useEditor.getState()
              if (editor.mode === 'build') editor.setMode('select')
              setTab(i)
            }}
          >
            {title}
          </button>
        ))}
      </div>
      <div className="min-h-0 flex-1 overflow-hidden">
        {selected === 0 ? (
          <ModelLibraryPanel />
        ) : (
          <Suspense fallback={<p className="p-3 text-xs">正在加载组合…</p>}>
            <Assemblies />
          </Suspense>
        )}
      </div>
    </div>
  )
}

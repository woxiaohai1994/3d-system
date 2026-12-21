'use client'

// Node registry bootstrap is loaded once at the root via
// `<ClientBootstrap>` in `app/layout.tsx` — no per-page side-effect
// import here.
import { useScene } from '@pascal-app/core'
import { applySceneGraphToEditor, type SceneGraph } from '@pascal-app/editor'
import { useI18n } from '@pascal-app/editor/i18n'
import { preloadSceneItems } from '@pascal-app/nodes'
import { useRouter, useSearchParams } from 'next/navigation'
import { useCallback, useEffect, useRef, useState } from 'react'
import { AIProvider } from '@/components/ai-panel'
import { upgradeHomes } from '@/lib/backlot/edit'
import { countGraphNodes, isEmptyGraphOverwrite } from '@/lib/empty-graph-guard'
import { SceneSaveSession } from '@/lib/scene-save-session'
import { type PersistedSceneGraph, sceneGraphSignature } from '@/lib/scene-signature'
import { sceneThumbnailUrl } from '@/lib/scene-thumbnail'
import { cn } from '@/lib/utils'
import { EditorShell } from './editor-shell'

export interface SceneMeta {
  id: string
  name: string
  projectId: string | null
  thumbnailUrl: string | null
  version: number
  createdAt: string
  updatedAt: string
  ownerId: string | null
  sizeBytes: number
  nodeCount: number
}

interface SceneLoaderProps {
  initialScene: SceneGraph
  meta: SceneMeta
}

interface LiveSceneEvent {
  eventId: number
  sceneId: string
  version: number
  kind: string
  createdAt: string
  graph: PersistedSceneGraph
}

/**
 * `?disable=postFx` is read at post-processing module load, so it only takes
 * effect on a full page load. Reading it here as well lets the flag survive a
 * client-side navigation, since `disablePostFx` is a live prop.
 */
function isLightPreviewQuery(searchParams: URLSearchParams): boolean {
  const disable = searchParams.get('disable') ?? ''
  return disable.split(',').some((p) => p.trim() === 'postFx')
}

export function SceneLoader({ initialScene, meta }: SceneLoaderProps) {
  const { t } = useI18n()

  const router = useRouter()
  const searchParams = useSearchParams()
  const saveSessionRef = useRef(new SceneSaveSession(meta.version))
  const savedMetaRef = useRef(meta)
  // Node count of the graph the server is known to hold. Guards against the
  // autosave wipe class: a save fired from a not-yet-hydrated (empty) editor
  // store must never overwrite a populated server copy.
  const serverNodeCountRef = useRef(meta.nodeCount)
  const lastRemoteGraphJsonRef = useRef<string | null>(null)
  const edits = useRef(0)
  const savedEdits = useRef(0)
  const blocked = useRef(false)
  const [conflict, setConflict] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)

  const lightPreview = isLightPreviewQuery(searchParams)

  useEffect(() => preloadSceneItems(initialScene.nodes), [initialScene])

  const handleLoad = useCallback(async () => upgradeHomes(initialScene), [initialScene])

  const handleSave = useCallback(
    async (graph: SceneGraph, options?: { keepalive?: boolean }) => {
      if (blocked.current) return
      const generation = edits.current
      const graphJson = sceneGraphSignature(graph)
      if (lastRemoteGraphJsonRef.current === graphJson) {
        savedEdits.current = generation
        return
      }
      lastRemoteGraphJsonRef.current = null

      // Wipe guard: never PUT an empty graph over a populated server copy.
      // An empty serialization here means the editor store was not hydrated
      // (load in flight or failed), not that the user deleted everything.
      const outgoingNodeCount = countGraphNodes(graph)
      if (isEmptyGraphOverwrite(outgoingNodeCount, serverNodeCountRef.current)) {
        console.error(
          `[scene-loader] Blocked autosave: refusing to overwrite scene ${meta.id} ` +
            `(${serverNodeCountRef.current} nodes on the server) with an empty graph.`,
        )
        setSaveError(t('Autosave blocked: the editor tried to save an empty scene'))
        return
      }

      return saveSessionRef.current.save(graphJson, async (version) => {
        try {
          const response = await fetch(`/api/scenes/${meta.id}`, {
            method: 'PUT',
            headers: {
              'Content-Type': 'application/json',
              'If-Match': String(version),
            },
            body: JSON.stringify({ graph }),
            // `keepalive` lets the request outlive a page unload (the autosave
            // flush on refresh/close). Browsers cap keepalive bodies at 64KB, so
            // only the unload flush opts in — normal debounced saves omit it and
            // can carry arbitrarily large scenes.
            keepalive: options?.keepalive,
          })

          if (response.status === 409) {
            const body = (await response.json().catch(() => null)) as { error?: string } | null
            if (body?.error === 'empty_graph_rejected') {
              // Server-side wipe guard (defense in depth behind the client-side
              // check above) — not a concurrent-session conflict.
              console.error(
                `[scene-loader] Server rejected an empty-graph save for scene ${meta.id}.`,
              )
              setSaveError(t('Autosave blocked: the editor tried to save an empty scene'))
              return
            }
            blocked.current = true
            setConflict(true)
            return
          }

          if (!response.ok) {
            setSaveError(t('Save failed ({status})', { status: response.status }))
            return
          }

          const next = (await response.json()) as SceneMeta
          savedEdits.current = Math.max(savedEdits.current, generation)
          savedMetaRef.current = next
          saveSessionRef.current.acknowledge(next.version)
          serverNodeCountRef.current = next.nodeCount
          setSaveError(null)
        } catch (error) {
          setSaveError(error instanceof Error ? error.message : t('Save failed'))
        }
      })
    },
    [meta.id, t],
  )

  useEffect(() => {
    const source = new EventSource(`/api/scenes/${meta.id}/events`)

    source.addEventListener('scene', (event) => {
      let payload: LiveSceneEvent
      try {
        payload = JSON.parse((event as MessageEvent<string>).data) as LiveSceneEvent
      } catch {
        return
      }
      if (payload.sceneId !== meta.id || blocked.current) return
      const signature = sceneGraphSignature(payload.graph)
      const origin = saveSessionRef.current.observe(
        payload.version,
        signature,
        edits.current !== savedEdits.current,
      )
      if (origin === 'old') return
      if (origin === 'conflict') {
        blocked.current = true
        setConflict(true)
        return
      }
      serverNodeCountRef.current = countGraphNodes(payload.graph)
      if (origin === 'own') {
        // A self echo can arrive before the PUT response. Reloading it resets
        // the active interaction and undo history despite no remote edit.
        setConflict(false)
        setSaveError(null)
        return
      }
      applySceneGraphToEditor(upgradeHomes(payload.graph))
      lastRemoteGraphJsonRef.current = sceneGraphSignature(useScene.getState())
      savedEdits.current = edits.current
      setConflict(false)
      setSaveError(null)
    })

    source.addEventListener('error', () => {
      if (source.readyState === EventSource.CLOSED) {
        setSaveError(t('Live scene connection closed'))
      }
    })

    return () => source.close()
  }, [meta.id, t])

  const handleThumb = useCallback(async (blob: Blob) => {
    const response = await fetch(sceneThumbnailUrl(savedMetaRef.current), {
      method: 'POST',
      body: blob,
    })
    if (!response.ok) throw new Error(`Thumbnail save failed (${response.status})`)
  }, [])

  return (
    <AIProvider key={meta.id} projectId={`scene:${meta.id}`}>
      <div className="scene-editor relative h-screen w-screen">
        {conflict && (
          <div className="pointer-events-auto absolute top-4 left-1/2 z-50 w-full max-w-md -translate-x-1/2 rounded-lg border border-border bg-background p-4 shadow-xl">
            <h2 className="font-semibold text-sm">{t('Another session saved first — refresh?')}</h2>
            <p className="mt-1 text-muted-foreground text-xs">
              {t("Your changes haven't been saved. Reload to pick up the latest version.")}
            </p>
            <div className="mt-3 flex items-center gap-2">
              <button
                className="rounded-md border border-border bg-accent px-3 py-1.5 font-medium text-xs hover:bg-accent/80"
                onClick={() => window.location.reload()}
                type="button"
              >
                {t('Reload')}
              </button>
              <button
                className="rounded-md border border-border bg-background px-3 py-1.5 font-medium text-xs hover:bg-accent/40"
                onClick={async () => {
                  const name = window.prompt(t('New scene name'), meta.name)
                  if (!name?.trim()) return
                  const { nodes, rootNodeIds, collections, materials, installedPlugins } =
                    useScene.getState()
                  try {
                    const response = await fetch('/api/scenes', {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({
                        name,
                        graph: { nodes, rootNodeIds, collections, materials, installedPlugins },
                      }),
                    })
                    if (!response.ok)
                      throw Error(t('Save-as failed ({status})', { status: response.status }))
                    window.location.assign(
                      '/scene/' + encodeURIComponent((await response.json()).id),
                    )
                  } catch (error) {
                    setSaveError(error instanceof Error ? error.message : t('Save failed'))
                  }
                }}
                type="button"
              >
                {t('Save as…')}
              </button>
            </div>
            {saveError && (
              <p role="alert" className="mt-2 text-xs text-destructive">
                {saveError}
              </p>
            )}
          </div>
        )}
        {saveError && !conflict && (
          <div className="pointer-events-auto absolute top-4 left-1/2 z-50 w-full max-w-md -translate-x-1/2 rounded-lg border border-destructive/50 bg-background p-3 shadow-xl">
            <p className="font-medium text-destructive text-xs">{saveError}</p>
          </div>
        )}
        <div className="pointer-events-none absolute top-4 right-4 z-40 flex flex-col items-end gap-1 md:top-14 md:flex-row md:items-center md:gap-2">
          <button
            aria-pressed={lightPreview}
            className={cn(
              'pointer-events-auto rounded-md border border-border px-3 py-1.5 font-medium text-xs shadow-sm backdrop-blur',
              lightPreview ? 'bg-accent' : 'bg-background/90 hover:bg-accent/40',
            )}
            onClick={() =>
              router.push(lightPreview ? `/scene/${meta.id}` : `/scene/${meta.id}?disable=postFx`)
            }
            title={t(
              'Skip the post-processing pipeline — lighter on the GPU, no ambient occlusion or selection outlines',
            )}
            type="button"
          >
            {t('Light preview')}
          </button>
        </div>
        <EditorShell
          disablePostFx={lightPreview}
          onLoad={handleLoad}
          onDirty={() => {
            edits.current++
          }}
          onSave={handleSave}
          onThumbnailCapture={handleThumb}
          projectId={meta.projectId ?? 'default'}
        />
      </div>
    </AIProvider>
  )
}

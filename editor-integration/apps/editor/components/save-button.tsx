'use client'

import { loadSceneFromLocalStorage, type SceneGraph } from '@pascal-app/editor'
import { useI18n } from '@pascal-app/editor/i18n'
import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useState } from 'react'

const EMPTY_GRAPH: SceneGraph = {
  nodes: {},
  rootNodeIds: [],
}

interface SaveButtonProps {
  sceneId: string
  name: string
  version: number
  getGraph: () => SceneGraph | null
}

/**
 * Creates a new empty scene and navigates the user to it.
 */
export function CreateSceneButton({
  fromDraft = false,
  label = fromDraft ? 'Share browser draft' : 'Create new scene',
}: { fromDraft?: boolean; label?: string } = {}) {
  const { t, label: tr } = useI18n()

  const router = useRouter()
  const [isCreating, setIsCreating] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [draft, setDraft] = useState<SceneGraph | null>(null)
  useEffect(() => {
    if (fromDraft) setDraft(loadSceneFromLocalStorage())
  }, [fromDraft])

  const handleCreate = useCallback(async () => {
    if (fromDraft && !draft) return
    setIsCreating(true)
    setError(null)
    try {
      const response = await fetch('/api/scenes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: t(fromDraft ? 'Browser draft' : 'Untitled scene'),
          graph: draft ?? EMPTY_GRAPH,
        }),
      })
      if (!response.ok) {
        setError(t('Failed to create scene ({status})', { status: response.status }))
        return
      }
      const meta = (await response.json()) as { id: string }
      router.push(`/scene/${meta.id}`)
    } catch (err) {
      setError(err instanceof Error ? err.message : t('Failed to create scene'))
    } finally {
      setIsCreating(false)
    }
  }, [router, t, fromDraft, draft])

  if (fromDraft && !draft?.rootNodeIds?.length) return null

  return (
    <div className="flex items-center gap-3">
      {error && <span className="text-destructive text-xs">{error}</span>}
      <button
        className="rounded-md border border-border bg-accent px-3 py-1.5 font-medium text-sm hover:bg-accent/80 disabled:opacity-50"
        disabled={isCreating}
        onClick={handleCreate}
        type="button"
      >
        {isCreating ? t('Creating…') : tr(label)}
      </button>
    </div>
  )
}

/**
 * Save + Save-as buttons that call the scenes API directly.
 * Used for UIs that want explicit save controls outside of the Editor's
 * built-in autosave plumbing.
 */
export function SaveButton({ sceneId, name, version, getGraph }: SaveButtonProps) {
  const { t } = useI18n()

  const router = useRouter()
  const [isSaving, setIsSaving] = useState(false)
  const [status, setStatus] = useState<string | null>(null)

  const handleSave = useCallback(async () => {
    const graph = getGraph()
    if (!graph) {
      setStatus(t('No scene to save'))
      return
    }
    setIsSaving(true)
    setStatus(null)
    try {
      const response = await fetch(`/api/scenes/${sceneId}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'If-Match': String(version),
        },
        body: JSON.stringify({ name, graph }),
      })
      if (response.status === 409) {
        setStatus(t('Conflict — reload to continue'))
        return
      }
      if (!response.ok) {
        setStatus(t('Save failed ({status})', { status: response.status }))
        return
      }
      setStatus(t('Saved'))
    } catch (error) {
      setStatus(error instanceof Error ? error.message : t('Save failed'))
    } finally {
      setIsSaving(false)
    }
  }, [getGraph, name, sceneId, version, t])

  const handleSaveAs = useCallback(async () => {
    const graph = getGraph()
    if (!graph) {
      setStatus(t('No scene to save'))
      return
    }
    const newName = typeof window !== 'undefined' ? window.prompt(t('New scene name'), name) : null
    if (!newName) return
    setIsSaving(true)
    setStatus(null)
    try {
      const response = await fetch('/api/scenes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: newName, graph }),
      })
      if (!response.ok) {
        setStatus(t('Save-as failed ({status})', { status: response.status }))
        return
      }
      const meta = (await response.json()) as { id: string }
      router.push(`/scene/${meta.id}`)
    } catch (error) {
      setStatus(error instanceof Error ? error.message : t('Save-as failed'))
    } finally {
      setIsSaving(false)
    }
  }, [getGraph, name, router, t])

  return (
    <div className="flex items-center gap-2">
      <button
        className="rounded-md border border-border bg-accent px-3 py-1.5 font-medium text-xs hover:bg-accent/80 disabled:opacity-50"
        disabled={isSaving}
        onClick={handleSave}
        type="button"
      >
        {isSaving ? t('Saving…') : t('Save')}
      </button>
      <button
        className="rounded-md border border-border bg-background px-3 py-1.5 font-medium text-xs hover:bg-accent/40 disabled:opacity-50"
        disabled={isSaving}
        onClick={handleSaveAs}
        type="button"
      >
        {t('Save as…')}
      </button>
      {status && <span className="text-muted-foreground text-xs">{status}</span>}
    </div>
  )
}

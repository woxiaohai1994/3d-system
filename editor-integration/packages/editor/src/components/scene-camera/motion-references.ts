import { type SceneTrack, useScene } from '@pascal-app/core'
import { useMemo } from 'react'
import { create } from 'zustand'
import useEditor from '../../store/use-editor'
import { animationData } from '../scene-animation/document'
import { useSceneAnimation } from '../scene-animation/store'

export const useMotionReferences = create<{
  pinnedIds: string[]
  visible: boolean
  togglePin: (id: string) => void
  toggleVisibility: () => void
}>((set) => ({
  pinnedIds: [],
  visible: true,
  togglePin: (id) =>
    set(({ pinnedIds }) =>
      pinnedIds.includes(id)
        ? { pinnedIds: pinnedIds.filter((entry) => entry !== id) }
        : { pinnedIds: [...pinnedIds, id], visible: true },
    ),
  toggleVisibility: () => set(({ visible }) => ({ visible: !visible })),
}))

const noTracks: SceneTrack[] = []

export function usePinnedMotionTracks(): SceneTrack[] {
  const ids = useMotionReferences((s) => s.pinnedIds)
  const nodes = useScene((s) => (ids.length ? s.nodes : null))
  const draft = useSceneAnimation((s) => (ids.length ? s.sceneDraft : null))
  return useMemo(() => {
    if (!nodes || !ids.length) return noTracks
    const data = draft ?? animationData()
    return ids.flatMap<SceneTrack>((id) => {
      const node = nodes[id as keyof typeof nodes]
      const track = data.tracks.find((entry) => entry.nodeId === id)
      if (!node || !track?.points.length || node.parentId !== track.parentId) return []
      return (track.kind === 'camera') === (node.type === 'scene-camera') ? [track] : []
    })
  }, [draft, ids, nodes])
}

export function useMotionReferencesVisible() {
  const visible = useMotionReferences((s) => s.visible)
  const presentation = useEditor((s) => s.isPreviewMode || s.isCaptureMode || s.isFirstPersonMode)
  const output = useSceneAnimation((s) => s.exporting || s.previewing || s.workspace === 'film')
  return visible && !presentation && !output
}

export function useReferenceCameraTrack() {
  const tracks = usePinnedMotionTracks()
  const visible = useMotionReferencesVisible()
  const open = useSceneAnimation((s) => s.open)
  if (!visible || !open) return null
  return tracks.filter((track) => track.kind === 'camera').at(-1) ?? null
}

export function useReferenceCameraId() {
  return useReferenceCameraTrack()?.nodeId ?? null
}

export function usePassiveMotionReference(id: string | null) {
  const pinned = useMotionReferences((s) => id !== null && s.pinnedIds.includes(id))
  const editingSegment = useSceneAnimation((s) => s.timelineVisible && !!s.segmentId)
  return pinned && !editingSegment
}

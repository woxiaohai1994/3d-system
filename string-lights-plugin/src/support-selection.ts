import { create } from 'zustand'

export const useSupportSelection = create<{
  nodeId: string | null
  index: number
  panel?: DOMRectReadOnly
  select: (nodeId: string, index: number, panel?: DOMRectReadOnly) => void
}>((set) => ({
  nodeId: null,
  index: 0,
  select: (nodeId, index, panel) => set({ nodeId, index, panel }),
}))

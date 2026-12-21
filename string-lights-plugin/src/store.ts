import { create } from 'zustand'
import { LightSettings, parseLightSettings, type Vec3 } from './schema'

export type QuickMode = 'auto' | 'straight' | 'sag' | 'bezier'
export const useLightDraft = create<{
  contour?: import('./contour').Contour
  contourUndo?: number[]
  sampling?: boolean
  install?: import('./install-plan').InstallScope
  settings: LightSettings
  points: Vec3[]
  anchors: LightSettings['anchors']
  nodeId: string | null
  elevation: number
  error: string
  finish: (() => void) | null
  cancel: (() => void) | null
  quick: QuickMode | null
  guideOnly: boolean
  extra: LightSettings | null
  shape: import('./path-template').ShapeDraft | null
  canopyPick: 'edge' | 'point'
  brush: 'paint' | 'erase' | null
  brushHistory: LightSettings[]
  direct: 'line' | 'host' | 'column' | 'opening' | null
  automatic: string | null
  eaveEdits?: import('./boundary-layout').EaveEdits
  issue: string
  confirmExit?: boolean
  extension?: { source: LightSettings; count: number; owner: string | null }
  showOriginal: boolean
  lockedView: boolean
  frameOffer?: { point: Vec3; glass: Vec3; door: boolean; accept: () => void }
  feedback: {
    point: Vec3
    height: number
    edge?: boolean
    targetId: string | null
  } | null
}>(() => ({
  settings: LightSettings.parse({
    bulbHead: 's14',
    bulbSize: 0.0558,
    drop: 0,
    jacket: 'black',
    cableColor: '#232427',
    cableRadius: 0.0019,
    colors: ['#ffe2a0'],
    spacing: 0.38,
    sag: 0.22,
  }),
  points: [],
  anchors: [],
  nodeId: null,
  elevation: 2.5,
  error: '',
  finish: null,
  cancel: null,
  quick: null,
  shape: null,
  direct: null,
  automatic: null,
  canopyPick: 'edge',
  brush: null,
  brushHistory: [],
  extra: null,
  guideOnly: false,
  showOriginal: false,
  lockedView: true,
  issue: '',
  feedback: null,
}))
export function setDraft(patch: Partial<LightSettings>) {
  useLightDraft.setState((s) => {
    const settings = parseLightSettings({ ...s.settings, ...patch })
    return patch.points && patch.anchors
      ? { settings, points: settings.points, anchors: settings.anchors }
      : { settings }
  })
}

export function followsFace(draft: ReturnType<typeof useLightDraft.getState>) {
  const cfg = draft.install
  return !!cfg?.parts && !cfg.part && !cfg.manual && !draft.settings.closed && !draft.nodeId
}

export function allowDraftExit() {
  const draft = useLightDraft.getState()
  if (
    (!draft.points.length || (followsFace(draft) && !draft.install?.editingLine)) &&
    !draft.install?.lines?.length &&
    !Object.values(draft.install?.existing ?? {}).some((r) => r.changes)
  )
    return true
  useLightDraft.setState({ confirmExit: true })
  return false
}

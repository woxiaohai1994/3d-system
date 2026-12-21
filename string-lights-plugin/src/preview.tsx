import { useEffect } from 'react'
import { observeLayerSelection } from './layer-selection'
import { observeHostClicks } from './host-click'
import BlendPreview from './blend-preview'
import SurfaceMovePreview from './surface-move-preview'
import { WallWashes } from './wash-renderer'
export default function Preview() {
  useEffect(observeHostClicks, [])
  useEffect(observeLayerSelection, [])
  return (
    <>
      <WallWashes />
      <BlendPreview />
      <SurfaceMovePreview />
    </>
  )
}

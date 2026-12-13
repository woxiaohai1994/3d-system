import BlendPreview from './blend-preview'
import SurfaceMovePreview from './surface-move-preview'
import { WallWashes } from './wash-renderer'
export default function Preview() {
  return (
    <>
      <WallWashes />
      <BlendPreview />
      <SurfaceMovePreview />
    </>
  )
}

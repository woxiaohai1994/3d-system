import { useChineseViewerText } from './use-viewer-language'

export function UnsupportedGpuViewerFallback() {
  const zh = useChineseViewerText()
  return (
    <div className="flex h-full min-h-64 w-full items-center justify-center bg-[#fafafa] p-6 text-center text-neutral-900">
      <div className="max-w-md rounded-2xl border border-neutral-200 bg-white p-6 shadow-sm">
        <h2 className="font-semibold text-lg">{zh ? '三维视图不可用' : '3D viewer unavailable'}</h2>
        <p className="mt-2 text-neutral-600 text-sm">
          {zh
            ? '浏览器未能启动 WebGPU 或 WebGL。请开启浏览器的硬件加速，或使用支持三维图形的浏览器重新打开编辑器。'
            : 'This browser or environment could not initialize WebGPU or WebGL, so Pascal cannot render the 3D scene here. Try opening the editor in a browser with hardware acceleration enabled.'}
        </p>
      </div>
    </div>
  )
}

export { detachHarness as stopAI, disconnectDesignPage, watchDesignRecovery } from './harness-task'
export { useAIChat } from './ai-chat-store'
export { bindAIProject, getAIAdapter } from './ai-preview-manager'
export { AIPreview2D, AIPreview3D } from './preview/preview-overlay'
export { setAIConnection } from './runtime/default-transport'

export { resetAIExecutionMode } from './ai-execution-mode'
export { executeWebSceneTool, hasScenePresets, type WebSceneCall } from './web-scene'

import { mintHostPanel, mintPlugin } from '@mint/pascal-plugin'
import {
  type AnyNodeDefinition,
  discoverPlugins,
  extendPluginDiscovery,
  loadPlugin,
  nodeRegistry,
  registerNode,
} from '@pascal-app/core'
import { registerEditorHostPanel } from '@pascal-app/editor'
import { registerAIPlugin } from '@pascal-app/editor/ai/plugins'
import { THUMBNAIL_EXTENSION } from '@pascal-app/editor/thumbnails'
import { builtinPlugin } from '@pascal-app/nodes'
import { bonesHostPanel, bonesPlugin } from '@pascal-app/plugin-bones'
import {
  environmentHostPanel,
  environmentPlugin,
  environmentPresentation,
} from '@pascal-app/plugin-environment'
import { poolHostPanel, poolPlugin } from '@pascal-app/plugin-pool'
import { streetscapeHostPanel, streetscapePlugin } from '@pascal-app/plugin-streetscape'
import { treesHostPanel, treesPlugin } from '@pascal-app/plugin-trees'
import { registerViewerPresentation } from '@pascal-app/viewer'
import { FLOWER_ART, GRASS_ART, TREE_ART } from '@trees/art'
import {
  stringLightsPanel,
  stringLightsPlugin,
  stringLightsPreview,
} from '@xiaohai/pascal-string-lights'
import { stringLightsAI } from '@xiaohai/pascal-string-lights/ai'

// Idempotency guards: HMR can reload this module, but `registerNode`
// throws on duplicate kinds. Flags live in the module closure so they
// reset on a hard reload but survive within a session.
let builtinsLoaded = false
let externalsLoading: Promise<void> | null = null

function isDev(): boolean {
  const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process
    ?.env
  return env?.NODE_ENV !== 'production'
}

/**
 * Synchronously register every built-in node kind. Runs as a side
 * effect at module import time so the registry is populated *before*
 * any downstream React tree renders — the previous async kick-off
 * (`void loadBuiltinNodes()`) only registered in a microtask, letting
 * the first SSR / hydration pass see an empty registry. The mismatch
 * surfaced as a hydration error at the `<html>` element and every
 * `NodeRenderer` resolving to `null` until later renders.
 *
 * `discoverPlugins()` (which may hit the network for external packs)
 * stays async and runs separately via `loadExternalPlugins()`.
 */
function loadBuiltinsSync(): void {
  if (builtinsLoaded) return
  builtinsLoaded = true
  for (const def of builtinPlugin.nodes ?? []) {
    // Skip kinds the registry already has. The module-closure flag
    // above resets on HMR, but the registry singleton (in @pascal-app/core)
    // persists — without this guard we'd throw on the first duplicate.
    if (nodeRegistry.has((def as AnyNodeDefinition).kind)) continue
    registerNode(def as AnyNodeDefinition)
  }

  if (isDev()) {
    const kinds = Array.from(nodeRegistry.entries(), ([k]) => k)
    if (typeof console !== 'undefined') {
      console.info(
        `[pascal:registry] loaded ${builtinPlugin.id} v${builtinPlugin.apiVersion} (${kinds.length} kinds: ${kinds.join(', ') || '∅'})`,
      )
    }
    // Expose the registry on globalThis for ad-hoc dev inspection. In
    // prod the registry is reachable through @pascal-app/core's
    // exports only.
    if (typeof globalThis !== 'undefined') {
      ;(globalThis as { __pascalNodeRegistry?: typeof nodeRegistry }).__pascalNodeRegistry =
        nodeRegistry
    }
  }
}

/**
 * Phase 6 plugin discovery hook — runs once, asynchronously, after the
 * synchronous builtins are already registered. Apps that ship external
 * node packs override the discovery via `setPluginDiscovery(...)`
 * before this module loads. See `wiki/architecture/plugin-authoring.md`.
 */
export function loadExternalPlugins(): Promise<void> {
  externalsLoading ??= (async () => {
    const externals = await discoverPlugins()
    for (const plugin of externals) {
      await loadPlugin(plugin)
    }
    if (isDev() && externals.length > 0 && typeof console !== 'undefined') {
      console.info(`[pascal:registry] + ${externals.length} discovered plugin(s)`)
    }
  })()
  return externalsLoading
}

// Register the first-party example node plugin alongside any host-provided
// discovery source instead of replacing it. Its Nature rail panel is host UI,
// so it is registered separately from the core plugin manifest.
const natureImages: Record<string, Record<string, string>> = {
  'trees:tree': TREE_ART,
  'trees:flower': FLOWER_ART,
  'trees:grass': GRASS_ART,
}
const streetTrees = () => import('../components/backlot-trees')
extendPluginDiscovery(async () => [
  {
    ...treesPlugin,
    nodes: treesPlugin.nodes?.map((def) => {
      const images = natureImages[def.kind]
      const extensions = images
        ? {
            ...def.extensions,
            [THUMBNAIL_EXTENSION]: {
              fields: ['preset'],
              image: (n: { preset: string }) => images[n.preset],
            },
          }
        : def.extensions
      return def.kind !== 'trees:tree'
        ? { ...def, extensions }
        : {
            ...def,
            extensions,
            renderer: {
              kind: 'parametric' as const,
              module: async () => ({ default: (await streetTrees()).TreeProxy }),
            },
            system: { ...def.system, module: streetTrees },
            bakeReplaceRenderer: {
              module: async () => ({ default: (await streetTrees()).BakedTrees }),
            },
          }
    }) as AnyNodeDefinition[],
  },
])
extendPluginDiscovery(async () => [stringLightsPlugin])
registerEditorHostPanel(stringLightsPanel)
registerAIPlugin(stringLightsAI)
registerViewerPresentation(stringLightsPreview)
registerEditorHostPanel(treesHostPanel)
extendPluginDiscovery(async () => [environmentPlugin])
registerEditorHostPanel({
  ...environmentHostPanel,
  component: () => import('../components/environment-settings'),
})
registerViewerPresentation(environmentPresentation)
registerViewerPresentation({
  id: 'scene:solar-lighting',
  component: () => import('../components/scene-lighting'),
})
extendPluginDiscovery(async () => [bonesPlugin])
// Opt-in: Bones ships uninstalled — users enable it per scene from the
// Plugins panel (engineering X-ray is a specialist view, not a default).
registerEditorHostPanel({ ...bonesHostPanel, defaultInstalled: false })
extendPluginDiscovery(async () => [mintPlugin])
registerEditorHostPanel(mintHostPanel)
extendPluginDiscovery(async () => [poolPlugin])
registerEditorHostPanel(poolHostPanel)
extendPluginDiscovery(async () => [streetscapePlugin])
// The upstream manifest still names 'Pascal' as creator; credit the author.
registerEditorHostPanel({
  ...streetscapeHostPanel,
  creator: { name: 'Sudhir Yadav', url: 'https://github.com/sudhir9297' },
})

loadBuiltinsSync()
void loadExternalPlugins()

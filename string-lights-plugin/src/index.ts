import { lazy } from 'react'
import InstallButton from './install-button'
import type { AnyNodeDefinition, Plugin } from '@pascal-app/core'
import type { EditorHostPanel } from '@pascal-app/editor'
import { stringLightDefinition } from './definition'
import { STRING_LIGHT_ICON } from './icon'
import { installedLights } from './installed'
import { LIGHT_KIND, PLUGIN_ID } from './schema'

export const stringLightsPlugin: Plugin = {
  id: PLUGIN_ID,
  apiVersion: 1,
  nodes: [stringLightDefinition as unknown as AnyNodeDefinition],
  inspectorExtensions: [
    {
      id: `${PLUGIN_ID}:installed`,
      pluginId: PLUGIN_ID,
      kinds: ['*'],
      excludeKinds: [
        LIGHT_KIND,
        'site',
        'building',
        'level',
        'zone',
        'guide',
        'measurement',
        'spawn',
        'scene-camera',
      ],
      title: '灯串',
      icon: { kind: 'url', src: STRING_LIGHT_ICON },
      component: () => import('./installed-inspector'),
      treeBadgeVisible: (node, nodes) => installedLights(nodes).byHost.has(node.id),
      treeBadge: () => import('./installed-badge'),
    },
  ],
}
export const stringLightsPanel: EditorHostPanel = {
  id: `${PLUGIN_ID}:panel`,
  pluginId: PLUGIN_ID,
  label: '灯串',
  description: '沿路径悬挂、绕柱缠绕，或在灌木中随机布灯。支持自定义灯泡模型。',
  icon: { kind: 'url', src: STRING_LIGHT_ICON },
  component: () => import('./catalog-panel'),
  selectionScope: 'visible-levels',
  selectionAction: InstallButton,
  selectionSummary: lazy(() => import('./host-light-summary')),
  defaultInstalled: true,
  creator: { name: '小海' },
}
export { stringLightDefinition } from './definition'
export { LIGHT_KIND, LightSettings, PLUGIN_ID, StringLightNode } from './schema'

export const stringLightsPreview = {
  id: `${PLUGIN_ID}:preview`,
  pluginId: PLUGIN_ID,
  component: () => import('./preview'),
}

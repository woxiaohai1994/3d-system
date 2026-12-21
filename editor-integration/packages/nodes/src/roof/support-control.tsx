'use client'

import { type RoofNode, useScene } from '@pascal-app/core'
import { SegmentedControl } from '@pascal-app/editor'
import { fitRoofToWalls } from './drawn-roof'

export function RoofSupportControl({ node }: { node: RoofNode }) {
  if (node.support?.kind === 'roof') return null
  return (
    <SegmentedControl
      onChange={(mode) => {
        if (mode === 'custom') {
          useScene.getState().updateNode(node.id, { support: { kind: 'level' } })
        } else {
          const scene = useScene.getState()
          scene.updateNodes(fitRoofToWalls(node, scene.nodes))
        }
      }}
      options={[
        { label: 'Follows walls', value: 'walls' },
        { label: 'Custom', value: 'custom' },
      ]}
      value={node.support?.kind === 'walls' ? 'walls' : 'custom'}
    />
  )
}

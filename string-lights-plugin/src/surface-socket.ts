import { type AnyNode, supportClearance } from '@pascal-app/core'
import { supportVolumes } from '@pascal-app/viewer'
import { Vector3 } from 'three'
import { builtinCapsule, surfaceOffset } from './bulb-shape'
import type { LightSettings, Vec3 } from './schema'

// The attachment controls the reach of each lamp, never the position of
// its support path. The scene supplies the solid behind each station.
export function surfaceSocket(n: LightSettings, nodes: Readonly<Record<string, AnyNode>>) {
  const first = n.anchors[0]
  if (!first?.normal) return
  const normal = new Vector3(...first.normal).normalize()
  const volumes = supportVolumes(first.nodeId, nodes)
  const cap = builtinCapsule(n)
  const clearance =
    cap && !(n.sway + n.angleJitter)
      ? Math.max(n.cableRadius, cap.radius) + 0.002
      : surfaceOffset(n, normal)
  const clip = n.fixture === 'clip'
  const axis = clip ? Math.cos((n.clipAngle * Math.PI) / 180) : n.orientation === 'up' ? 1 : -1
  const extent = cap ? Math.max(cap.a.length(), cap.b.length()) : n.bulbSize * 2
  const below =
    n.fixture === 'icicle' || n.fixture === 'curtain'
      ? n.dropLength * (1 + n.naturalness * 0.09)
      : n.drop + Math.max(0, -axis) * (extent + (clip ? 0.012 : 0))
  const above = Math.max(0, axis) * (extent + (clip ? 0.012 : 0))
  return (origin: Vec3) => {
    const offset = supportClearance(volumes, normal.toArray(), origin, clearance, below, above)
    const distance = Math.max(
      offset,
      clearance - (n.cableRadius - (n.frameSeat?.inset ?? 0)),
      clip ? 0.015 : 0,
    )
    if (distance > 1e-6)
      return new Vector3(...origin).addScaledVector(normal, distance).toArray() as Vec3
  }
}

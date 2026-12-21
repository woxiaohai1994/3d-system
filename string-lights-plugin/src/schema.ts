import { cableSpec, heads } from './appearance'
import {
  AssetUrl,
  BaseNode,
  nodeType,
  objectId,
  PointAttachment,
  PointSetAttachment,
} from '@pascal-app/core'
import { MAX_GUIDE_POINTS } from '@pascal-app/core/schema'
import { z } from 'zod'
import { cellCount } from './bush-coverage'
import { LightZoneRef } from './light-zone-schema'
import { reachScale } from './photometry'

export const PLUGIN_ID = 'xiaohai:string-lights'
export const LIGHT_KIND = 'xiaohai:string-light'
export const MAX_BULBS = 2000
export const MAX_SUPPORTS = MAX_GUIDE_POINTS
const finite = z.number().finite()
const fraction = finite.min(0).max(1)
const coordinate = finite.min(-100000).max(100000)
export const Vec3 = z.tuple([coordinate, coordinate, coordinate])
export type Vec3 = z.infer<typeof Vec3>
const color = z.string().regex(/^#[0-9a-fA-F]{6}$/)
export const BulbAsset = z.object({
  id: z.string().min(1),
  name: z.string(),
  src: AssetUrl,
  dimensions: Vec3.default([1, 1, 1]),
  scale: Vec3.default([1, 1, 1]),
  rotation: Vec3.default([0, 0, 0]),
  offset: Vec3.default([0, 0, 0]),
  connection: Vec3.default([0, 0, 0]),
  emissionMaterials: z.array(z.string()).default([]),
  availableMaterials: z.array(z.string()).default([]),
})
export type BulbAsset = z.infer<typeof BulbAsset>
export const LightSettings = z.object({
  modelPart: z.object({ key: z.string().max(200), label: z.string().max(100) }).optional(),
  wire: z.enum(['twist', 'outdoor', 'pair']).default('outdoor'),
  lens: z.enum(['facet', 'frost', 'clear']).optional(),
  jacket: z.enum(['green', 'black', 'clear']).optional(),
  wrapStyle: z.enum(['slope', 'level']).optional(),
  savedPalette: z.array(color).min(2).max(12).optional(),
  savedColor: color.optional(),
  savedBrightness: finite.min(0).max(10).optional(),
  fixture: z.enum(['strand', 'clip', 'stake', 'curtain', 'icicle']).default('strand'),
  clipMount: z.enum(['edge', 'plate']).optional(),
  clipAngle: finite.min(-180).max(180).default(180),
  stakeDepth: finite.min(0).max(0.24).default(0.08),
  depthJitter: finite.min(0).max(0.12).default(0.01),
  hemStyle: z.enum(['even', 'icicle', 'wave', 'alternating']).optional(),
  floorGap: finite.min(0).max(10).default(0.08),
  skipDoorways: z.boolean().default(true),
  skippedSpans: z
    .array(
      z
        .int()
        .min(0)
        .max(MAX_SUPPORTS - 1),
    )
    .max(MAX_SUPPORTS)
    .optional(),
  dropLength: finite.min(0.04).max(20).default(1.2),
  dropSpacing: finite.min(0.04).max(2).default(0.15),
  mode: z.enum(['path', 'wrap', 'scatter']).default('path'),
  position: Vec3.default([0, 0, 0]),
  rotation: Vec3.default([0, 0, 0]),
  points: z
    .array(Vec3)
    .min(2)
    .max(MAX_SUPPORTS)
    .default([
      [0, 2.5, 0],
      [5, 2.5, 0],
    ]),
  missingSupports: z
    .array(
      z
        .int()
        .min(0)
        .max(MAX_SUPPORTS - 1),
    )
    .max(MAX_SUPPORTS)
    .optional(),
  anchors: z
    .array(
      z.object({
        index: z.number().int().min(0),
        nodeId: z.string(),
        localPosition: Vec3,
        referencePosition: Vec3,
        attachment: PointAttachment.optional(),
        normal: Vec3.optional(),
      }),
    )
    .max(MAX_SUPPORTS)
    .default([]),
  lineStations: z
    .array(fraction)
    .min(2)
    .max(4096)
    .refine((s) => s[0] === 0 && s.at(-1) === 1 && s.every((v, i) => !i || v > s[i - 1]!))
    .optional(),
  lineForm: z
    .object({
      kind: z.enum(['straight', 'drape', 'swag', 'wave', 'zigzag', 'custom']),
      count: z.int().min(1).max(64),
      depth: finite.min(0).max(20),
      from: fraction,
      to: fraction,
      snap: z.boolean(),
      knots: z
        .array(z.object({ t: fraction, y: finite.min(-20).max(20) }))
        .max(131)
        .optional(),
    })
    .refine(
      (f) =>
        f.to > f.from &&
        (!f.knots ||
          (f.knots.length >= 2 &&
            f.knots[0]!.t === 0 &&
            f.knots[0]!.y === 0 &&
            f.knots.at(-1)!.y === 0 &&
            f.knots.at(-1)!.t === 1 &&
            f.knots.every((k, i) => !i || k.t > f.knots![i - 1]!.t))),
    )
    .optional(),
  curve: z.enum(['sag', 'straight', 'smooth', 'bezier']).default('sag'),
  tangents: z
    .array(z.object({ incoming: Vec3, outgoing: Vec3 }).nullable())
    .max(MAX_SUPPORTS)
    .optional(),
  spanKinds: z
    .array(z.enum(['sag', 'straight', 'smooth', 'bezier']))
    .max(MAX_SUPPORTS)
    .optional(),
  sag: finite.min(0).max(20).default(0.45),
  spanSag: z.array(finite.min(0).max(20)).max(MAX_SUPPORTS).default([]),
  closed: z.boolean().default(false),
  lightZone: LightZoneRef.optional(),
  quickMount: z
    .enum([
      'column',
      'gazebo',
      'rim',
      'door',
      'window',
      'fence',
      'bush',
      'tree',
      'wreath',
      'vine',
      'wall',
      'eave',
      'path',
    ])
    .optional(),
  fenceSide: z.union([z.literal(1), z.literal(-1)]).optional(),
  railSeat: z
    .object({
      cross: finite.min(-3).max(3),
      inset: finite.min(0).max(0.003),
      run: z
        .object({
          all: z.boolean(),
          portion: finite.min(0.01).max(1),
          shift: finite,
          phase: z.boolean().optional(),
        })
        .optional(),
    })
    .optional(),
  frameSeat: z
    .object({
      // Position across the actual trim, from wall edge to opening edge.
      across: fraction,
      sides: z
        .object({ left: fraction, right: fraction, top: fraction, bottom: fraction })
        .optional(),
      inset: finite.min(0).max(0.003),
    })
    .optional(),
  frameRange: z
    .union([
      z.enum(['outline', 'three', 'top']),
      z
        .object({ start: fraction, end: fraction })
        .refine((r) => r.start !== r.end && !(r.start === 1 && r.end === 0)),
    ])
    .optional(),
  boundary: z
    .object({
      range: z.enum(['loop', 'edge']),
      taut: z.boolean().optional(),
      spans: finite.int().min(1).max(8).optional(),
      side: z.enum(['left', 'right', 'both']),
      distance: finite.min(0).max(2),
      edge: finite.int().min(0).max(511),
      rim: z
        .object({
          shift: finite.min(-0.5).max(0.5),
          // Host-local unoffset contact. A single exposed edge has no
          // perimeter, so adjusting its inset must not rerun a loop search.
          open: z
            .object({
              a: Vec3,
              b: Vec3,
              normal: Vec3,
              // Present on a picked plane, including [] for a straight
              // edge. Its normal is fixed even as the wire turns.
              via: z
                .array(Vec3)
                .max(MAX_SUPPORTS - 2)
                .optional(),
            })
            .optional(),
          // Signed arc position and turn factor. A short section can stop
          // just before an inside corner that still obstructs its last bulb.
          turns: z
            .array(z.tuple([finite, finite.min(0).max(10)]))
            .max(MAX_SUPPORTS)
            .optional(),
          cuts: z
            .array(
              z.tuple([finite.int().min(0).max(511), finite.min(0).max(1), finite.min(0).max(1)]),
            )
            .max(512)
            .optional(),
          inset: finite.min(0).max(0.003),
        })
        .optional(),
      // Fraction along the picked edge, independent of camera and model dimensions.
      contact: finite.min(0).max(1).optional(),
      reverse: z.boolean(),
      exterior: z.boolean().optional(),
      // Independent installations keep their original host group on contact.
      sections: z.array(z.string().min(1)).min(1).max(100).optional(),
      // Detached eaves have no active anchors. Retain only local adjustments
      // until the same roof sections touch again, including across saves.
      detached: z
        .array(
          z.object({
            nodeId: z.string().min(1),
            corner: z.string().min(1),
            lift: finite,
            skip: z.boolean(),
            first: z.boolean(),
          }),
        )
        .optional(),
    })
    .refine((v) => v.taut === true || v.rim !== undefined || v.distance >= 0.01, {
      path: ['distance'],
    })
    .optional(),
  canopy: z
    .object({
      pattern: z.enum(['parallel', 'fan']),
      rows: finite.int().min(2).max(24),
      flip: z.boolean(),
    })
    .optional(),
  winding: z
    .object({
      seated: z.boolean().optional(),
      bottom: finite.min(0).max(1),
      top: finite.min(0).max(1),
      turns: finite.int().min(1).max(18),
      reverse: z.boolean(),
      style: z.enum(['slope', 'level']).optional(),
    })
    .optional(),
  foliage: z
    .object({
      bottom: finite.min(0).max(1),
      top: finite.min(0).max(1),
      inset: finite.min(0).max(0.25),
      turns: finite.int().min(1).max(14).optional(),
      density: finite.min(0.1).max(3).optional(),
      cells: z
        .array(
          finite
            .int()
            .min(0)
            .max(cellCount - 1),
        )
        .min(1)
        .max(cellCount)
        .optional(),
    })
    .optional(),
  surfaceSnap: z.boolean().default(true),
  surfaceTargets: z.array(z.string().min(1)).max(100).default([]),
  blend: z
    .object({
      fromId: z.string().min(1),
      toId: z.string().min(1),
      fraction: finite.min(0).max(1),
      reverse: z.boolean().default(false),
      followSag: z.boolean().default(true),
    })
    .nullable()
    .default(null),
  radius: finite.min(0.02).max(50).default(0.6),
  topRadius: finite.min(0.02).max(50).default(0.6),
  height: finite.min(0.02).max(100).default(3),
  turns: finite.min(0.1).max(100).default(5),
  phase: finite.default(0),
  region: Vec3.refine(
    (v) => v.every((n) => n >= 0.02 && n <= 100),
    '区域尺寸需要在 0.02 至 100 米之间',
  ).default([3, 2, 3]),
  regionShape: z.enum(['ellipsoid', 'box']).default('ellipsoid'),
  scatterFrame: z.tuple([Vec3, Vec3, Vec3, Vec3]).nullable().default(null),
  scatterAttachment: PointSetAttachment.extend({
    points: PointSetAttachment.shape.points.length(4),
  })
    .nullable()
    .default(null),
  depth: finite.min(0.01).max(1).default(0.4),
  minDistance: finite.min(0).max(5).default(0.08),
  // Surveyed paths can retain uneven mount intervals when count matches.
  mountsAtPoints: z.boolean().optional(),
  distribution: z.enum(['count', 'spacing', 'density']).default('spacing'),
  count: z.number().int().min(1).max(MAX_BULBS).default(30),
  spacing: finite.min(0.02).max(20).default(0.35),
  density: finite.min(0.1).max(1000).default(20),
  bulbHead: z.enum(['s14', 'c6', 'c9', 'mini']).default('s14'),
  naturalness: finite.min(0).max(1).default(0),
  axialJitter: finite.min(0).max(Math.PI).default(0),
  orientation: z.enum(['down', 'up', 'tangent', 'branch', 'outward', 'original']).default('down'),
  bulbSize: finite.min(0.001).max(1).default(0.0558),
  modelScale: finite.min(0.001).max(100).default(1),
  asset: BulbAsset.nullable().default(null),
  drop: finite.min(0).max(5).default(0),
  cableVisible: z.boolean().default(true),
  cableRadius: finite.min(0.0001).max(0.1).default(0.0019),
  cableColor: color.default('#232427'),
  colors: z.array(color).min(1).max(12).default(['#ffe2a0']),
  colorRule: z.enum(['uniform', 'sequence', 'blocks', 'gradient', 'random']).default('uniform'),
  blockSize: z.number().int().min(1).max(100).default(3),
  seed: z.number().int().min(0).max(2147483647).default(1),
  cableJitter: finite.min(0).max(2).default(0),
  angleJitter: finite.min(0).max(Math.PI).default(0),
  sway: finite.min(0).max(1).default(0),
  swaySpeed: finite.min(0.05).max(10).default(1),
  brightness: finite.min(0).max(10).default(1.5),
  reachScale: finite.min(reachScale.min).max(reachScale.max).default(reachScale.default),
  effect: z
    .enum([
      'steady',
      'pulse',
      'twinkle',
      'chase',
      'waves',
      'sequential',
      'slow-fade',
      'combination',
    ])
    .default('steady'),
  effectSpeed: finite.min(0.05).max(10).default(1),
  followSun: z.boolean().optional(),
  blinkShare: finite.min(0).max(1).optional(),
  playbackRate: finite.min(0.1).max(4).default(1),
})
export type LightSettings = z.infer<typeof LightSettings>
export function parseLightSettings(input: unknown): LightSettings {
  const value = LightSettings.parse(input)
  if (!value.asset) {
    const head = value.bulbHead
    const profile = heads[head]
    value.bulbSize = profile.size
    if (
      value.wire !== profile.wire ||
      (head === 's14' && value.jacket && value.jacket !== 'black')
    ) {
      const spec = cableSpec(head, value.jacket)
      Object.assign(value, spec)
    }
  }
  return value
}
export const StringLightNode = BaseNode.extend({
  id: objectId('stringlight'),
  type: nodeType(LIGHT_KIND),
  ...LightSettings.shape,
})
export type StringLightNode = z.infer<typeof StringLightNode>
// Drafts can start from defaults. Saved products must identify their wire and head.
export const SavedStringLight = StringLightNode.extend({
  wire: LightSettings.shape.wire.removeDefault(),
  bulbHead: LightSettings.shape.bulbHead.removeDefault(),
}).refine((n) => !!n.asset || heads[n.bulbHead].wire === n.wire, { message: '线材与灯头不匹配' })
export function isStringLight(node: unknown): node is StringLightNode {
  return !!node && typeof node === 'object' && 'type' in node && node.type === LIGHT_KIND
}

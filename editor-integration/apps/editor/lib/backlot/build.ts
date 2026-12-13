import type { AnyNode } from '@pascal-app/core'
import {
  BlockNode,
  BuildingNode,
  CeilingNode,
  ColumnNode,
  createBoxBlockTopology,
  DoorNode,
  generateId,
  ItemNode,
  LevelNode,
  RoofNode,
  RoofSegmentNode,
  SiteNode,
  SlabNode,
  StairNode,
  StairSegmentNode,
  WallNode,
  WindowNode,
} from '@pascal-app/core/schema'
import { PoolNode } from '@pascal-app/plugin-pool'
import { eaveBinding } from '@xiaohai/pascal-string-lights/eaves'
import { layoutOnHost } from '@xiaohai/pascal-string-lights/layout'
import { StringLightNode } from '@xiaohai/pascal-string-lights/schema'
import {
  activeLots,
  type Channel,
  districtFor,
  type Entry,
  type Marker,
  type Plan,
  palettes,
  seasonalLawns,
  seasonalLeaves,
  type Vec,
} from './catalog'
import { houseAttributes, partAttributes } from './edit'
import furniture from './furnishings.json'
import oak from './oak7.json'

export type Nodes = Record<string, Entry>
type Parent = { id: string }
type Asset = keyof typeof oak.assets
type P2 = [number, number]
type RoofSpec = {
  width: number
  depth: number
  roofType: 'gable' | 'hip' | 'shed'
  pitch: number
  rotation?: number
  wallHeight?: number
  wallShell?: 'omit'
}
const lib = (id: string) => 'library:' + id
export function oakAsset(key: Asset) {
  const d = oak.assets[key]
  return ItemNode.parse({
    asset: {
      id: 'oak7-' + key,
      category: 'decor',
      name: d.name,
      thumbnail: '',
      dimensions: d.dimensions,
      src: '/backlot/oak7/' + key + '.glb',
    },
  }).asset
}
export const oakKeys = Object.keys(oak.assets) as Asset[]
class SetBuilder {
  nodes: Nodes = {}
  site: SiteNode
  lot = 0
  constructor(readonly plan: Plan) {
    const width = plan.onlyLot === undefined ? 34 : 11
    const rear = plan.district === 'cedar' ? -28 : plan.district === 'sunset' ? -24 : -15
    this.site = SiteNode.parse({
      name: plan.kind === 'oak' ? '橡树庄园' : districtFor(plan).name,
      polygon: {
        type: 'polygon',
        points:
          plan.kind === 'oak'
            ? [
                [-13, -15],
                [13, -15],
                [13, 17],
                [-13, 17],
              ]
            : [
                [-width, rear],
                [width, rear],
                [width, 20],
                [-width, 20],
              ],
      },
    })
    this.nodes[this.site.id] = this.site
  }
  add<T extends Entry>(parent: Parent, node: T, mark: Partial<Marker> = {}): T {
    node.parentId = parent.id
    node.metadata = {
      ...node.metadata,
      ...partAttributes(node, mark),
      ...(node.type === 'building' ? houseAttributes(this.plan, this.lot) : {}),
    }
    this.nodes[node.id] = node
    this.nodes[parent.id]?.children?.push(node.id)
    return node
  }
  building(name: string, x = 0) {
    const building = this.add(this.site, BuildingNode.parse({ name, position: [x, 0, 0] }))
    return this.add(building, LevelNode.parse({ name: name + ' · 首层', level: 0, height: 3.1 }))
  }
  model(
    level: Parent,
    key: Asset,
    position?: Vec,
    rotation = 0,
    mark: Partial<Marker> = {},
    visible = true,
  ) {
    const d = oak.assets[key]
    return this.add(
      level,
      ItemNode.parse({
        name: d.name,
        position: position ?? d.position,
        rotation: [0, rotation, 0],
        visible,
        asset: oakAsset(key),
      }),
      mark,
    )
  }
  item(level: Parent, key: keyof typeof furniture, x: number, z: number, angle = 0, y = 0.02) {
    const a = furniture[key]
    return this.add(
      level,
      ItemNode.parse({
        name: a.name,
        position: [x, y, z],
        rotation: [0, angle, 0],
        asset: {
          ...a,
          id: key,
          src: '/items/' + key + '/model.glb',
          thumbnail: '/items/' + key + '/thumbnail.webp',
        },
      }),
    )
  }
  slab(
    level: Parent,
    name: string,
    x: number,
    z: number,
    w: number,
    d: number,
    m: string,
    y = 0.012,
    role = 'floor',
  ) {
    return this.add(
      level,
      SlabNode.parse({
        name,
        elevation: y,
        thickness: 0.09,
        slots: { surface: lib(m) },
        polygon: [
          [x - w / 2, z - d / 2],
          [x + w / 2, z - d / 2],
          [x + w / 2, z + d / 2],
          [x - w / 2, z + d / 2],
        ],
      }),
      { role },
    )
  }
  box(
    level: Parent,
    name: string,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    m: string,
  ) {
    return this.add(
      level,
      BlockNode.parse({
        name,
        position: [x, y, z],
        topology: createBoxBlockTopology(w, h, d),
        slots: { body: lib(m) },
      }),
    )
  }
  tree(
    level: Parent,
    x: number,
    z: number,
    preset: 'oak' | 'bush' | 'pine' | 'aspen',
    height: number,
    seed: number,
  ) {
    const deciduous = preset === 'oak' || preset === 'aspen'
    this.add(
      level,
      {
        object: 'node',
        id: generateId('tree'),
        type: 'trees:tree',
        visible: true,
        parentId: level.id,
        name: deciduous ? '庭院落叶树' : preset === 'pine' ? '松树' : '灌木',
        metadata: {},
        position: [x, 0, z],
        rotation: [0, (seed + 2.4 * x + 0.7 * z) % (Math.PI * 2), 0],
        preset,
        size: 'small',
        height,
        seed,
        foliageDensity: 0.9,
        trunkThickness: 1,
        leafless: deciduous && this.plan.season === 3,
        leafColor: deciduous ? seasonalLeaves[this.plan.season] : '#386540',
      },
      { role: deciduous ? 'leaf' : 'evergreen' },
    )
  }
  light(
    level: Parent,
    channel: Channel,
    name: string,
    points: number[][],
    extras: Partial<StringLightNode> = {},
    mark: Partial<Marker> = {},
  ) {
    const lot = this.plan.lots[this.lot]!
    const porch = channel === 'porch' || channel === 'yard',
      c9 = channel === 'path' || channel === 'eave'
    const colors = palettes[lot.palette]!
    return this.add(
      level,
      StringLightNode.parse({
        name,
        points,
        visible: true,
        style: porch ? 's14' : c9 ? 'c9' : 'inline',
        bulbHead: porch ? 's14' : c9 ? 'c9' : 'mini',
        arrangement: porch ? 'pendant' : 'direct',
        orientation: porch ? 'down' : 'up',
        curve: 'straight',
        brightness: 2.2,
        spacing: porch ? 0.46 : c9 ? 0.3 : 0.14,
        drop: porch ? 0.09 : 0,
        bulbSize: porch ? 0.065 : c9 ? 0.048 : 0.023,
        seed: 73 + this.lot * 57 + level.id.length + Object.keys(this.nodes).length,
        colors,
        colorRule: colors.length === 1 ? 'uniform' : 'sequence',
        effect:
          channel === 'tree' || channel === 'crown' || channel === 'bush' ? 'twinkle' : 'steady',
        blinkShare: 0.35,
        ...extras,
      }),
      { channel, ...mark },
    )
  }
  roof(level: Parent, name: string, position: Vec, spec: RoofSpec, role: string) {
    const body = this.add(
      level,
      RoofNode.parse({
        name,
        position,
        topMaterialPreset: lib(this.plan.lots[this.lot]!.roofFinish ?? 'roof-classicshingles'),
        wallMaterialPreset: lib('preset-softwhite'),
        edgeMaterialPreset: lib(this.plan.lots[this.lot]!.paint),
      }),
      { role },
    )
    const segment = this.add(
      body,
      RoofSegmentNode.parse({ name: name + ' · 坡面', wallHeight: 0.26, overhang: 0.33, ...spec }),
      { role },
    )
    const binding = eaveBinding(body, segment)
    this.light(
      level,
      'eave',
      name + ' · C9',
      binding.points,
      { anchors: binding.anchors },
      { role },
    )
  }
  wall(level: Parent, start: P2, end: P2, name: string) {
    const finish = this.plan.lots[this.lot]!.paint
    return this.add(
      level,
      WallNode.parse({
        name,
        start,
        end,
        height: 3.1,
        thickness: 0.18,
        frontSide: 'exterior',
        backSide: 'interior',
        slots: { exterior: lib(finish), interior: lib('preset-cream') },
      }),
      { role: 'facade' },
    )
  }
  window(wall: WallNode, u: number, w = 1.28, h = 1.6) {
    this.add(
      wall,
      WindowNode.parse({
        name: '分格窗',
        wallId: wall.id,
        width: w,
        height: h,
        position: [u, 1.64, 0],
        columnRatios: [1, 1],
        rowRatios: [1, 1, 1],
        frameThickness: 0.065,
        frameDepth: 0.22,
        slots: { frame: lib(this.lot === 0 ? 'preset-charcoal' : 'preset-white') },
      }),
    )
  }
  door(wall: WallNode, u: number, width = 1.12, garage = false) {
    const h = garage ? 2.45 : 2.28
    this.add(
      wall,
      DoorNode.parse({
        name: garage ? '车库卷门' : '入户门',
        wallId: wall.id,
        width,
        height: h,
        position: [u, h / 2, 0],
        frameDepth: 0.21,
        doorType: garage ? 'garage-sectional' : 'hinged',
        doorCategory: garage ? 'garage' : 'interior',
        trackStyle: garage ? 'overhead' : 'none',
        slots: {
          panel: lib(garage ? 'flooring-garagedoor' : 'preset-deepteal'),
          frame: lib('preset-softwhite'),
        },
      }),
    )
  }
  yard(level: Parent, depth: number, pool: boolean) {
    const decking = 'wood-woodplank19'
    const wood = 'wood-woodfine13'
    const paver = 'concrete-plate'
    const name = pool ? '泳池露台' : '公园步道'
    const z = pool ? -15.6 : -19
    const material = pool ? 'preset-softwhite' : 'preset-charcoal'
    const base = pool ? 0.2 : 0.064
    if (pool) {
      // Split the surround into four real editable strips. Nothing covers the water.
      this.slab(level, '后院台阶', 0, -depth - 0.43, 3, 0.86, paver, 0.1)
      this.slab(
        level,
        '池畔休息区',
        0,
        (-depth - 0.86 + z + 2.2) / 2,
        15,
        -z - depth - 0.86 - 2.2,
        paver,
        base,
      )
      this.slab(level, '池后平台', 0, z - 3.4, 15, 2.4, decking, base)
      for (const side of [-1, 1])
        this.slab(level, '池侧平台', side * 5.85, z, 3.3, 4.4, paver, base)
      this.add(
        level,
        PoolNode.parse({
          name: '后院泳池',
          position: [0, 0, z],
          finishedDeckElevation: base,
          designWaterElevation: base - 0.075,
          waterMode: 'calm',
          waterQuality: 'medium',
          copingColor: '#d0c2aa',
          shallowWaterColor: '#64c1c9',
          deepWaterColor: '#1b7085',
          copingStyle: 'continuous',
        }),
        { role: 'pool' },
      )
      for (const side of [-1, 1]) {
        this.item(level, 'lounge-chair', side * 5.94, z + 1.1, (side * -Math.PI) / 2, base + 0.008)
        this.model(level, 'potted', [side * 6.38, base + 0.002, z - 1.28])
        this.box(level, '庭院隐私墙', side * 8.6, 0, z + 1, 0.19, 1.63, 13, 'preset-softwhite')
        for (const x of [1.1, 3.15, 5.2, 7.25])
          this.tree(level, side * x, -21.45, 'bush', 1.9, 14 + x * 20)
        this.tree(level, side * 9.4, -17, 'aspen', 6.2, 15)
      }
      this.box(level, '泳池围墙', 0, 0, -22.4, 17.38, 1.83, 0.19, 'preset-softwhite')
    } else {
      this.slab(
        level,
        '社区绿地',
        0,
        -20.1,
        22,
        13.9,
        seasonalLawns[this.plan.season]!,
        0.006,
        'lawn',
      )
      this.slab(level, '林荫步道', 0, z, 22, 2.68, paver, base)
      this.slab(level, '后院小径', 0, (-depth + z + 1.34) / 2, 1.59, -z - depth - 1.34, paver, base)
      this.slab(level, '木亭基座', -5.5, z - 4.2, 5.4, 5.4, decking, 0.14)
      this.model(level, 'pavilion', [-5.5, 0.144, z - 4.2])
      for (const x of [-4.6, 4.6]) {
        for (const v of [-1, 1])
          this.box(level, '长椅 · 铸铁脚', x + v * 0.79, 0.01, z + 2, 0.09, 0.42, 0.48, material)
        for (let j = 0; j < 4; j++)
          this.box(level, '长椅 · 座板', x, 0.43, z + 1.82 + j * 0.134, 2.04, 0.06, 0.125, wood)
        for (const v of [-1, 1])
          this.box(
            level,
            '长椅 · 靠背支架',
            x + v * 0.79,
            0.41,
            z + 2.26,
            0.08,
            0.5,
            0.06,
            material,
          )
        for (let j = 0; j < 3; j++)
          this.box(level, '长椅 · 靠背', x, 0.57 + j * 0.14, z + 2.19, 2.04, 0.115, 0.058, wood)
      }
      for (const [x, d] of [
        [-8.8, 3.5],
        [8, 3.1],
        [5.7, -4.3],
        [-0.75, -6.1],
        [-9, -6.1],
      ] as const)
        this.tree(level, x, z + d, x < 0 ? 'oak' : 'aspen', 6.8 + x * 0.1, 23 + this.lot)
    }
    const points: Vec[] = []
    const xs = pool ? [-6.95, 6.95] : [-9, 0, 9]
    for (const [i, d] of (pool ? [3.1, -3.63] : [1.35, -1.35]).entries()) {
      for (const x of i === 0 ? xs : [...xs].reverse()) {
        const h = pool ? 3.25 : 3.7
        this.box(level, name + ' · 灯柱', x, base, z + d, 0.12, h, 0.12, material)
        this.box(level, '灯柱顶盖', x, base + h, z + d, 0.19, 0.065, 0.19, material)
        points.push([x, base + h - 0.06, z + d])
      }
    }
    this.light(level, 'yard', name + ' · 爱迪生灯串', points, {
      curve: 'sag',
      sag: 0.44,
      spacing: 0.51,
    })
  }
  house(i: number) {
    this.lot = i
    const district = districtFor(this.plan)
    const sunset = district.key === 'sunset',
      cedar = district.key === 'cedar'
    const h = district.homes[i]!,
      { width: w, depth: d, x } = h,
      a = w / 2,
      lot = this.plan.lots[i]!
    const floor = this.building(h.name, this.plan.onlyLot === undefined ? x : 0)
    const upstairs =
      h.floors === 2
        ? this.add(
            { id: floor.parentId! },
            LevelNode.parse({ name: h.name + ' · 二层', level: 1, height: 3.1 }),
          )
        : null
    const door = i === 1 ? -0.85 : 0
    const gx = a + 2.36
    for (const level of [floor, upstairs]) {
      if (!level) continue
      this.slab(
        level,
        '橡木地板',
        0,
        -d / 2,
        w,
        d,
        'wood-floorplank1',
        0.01,
        level.level ? 'upperFloor' : 'mainFloor',
      )
      const front = this.wall(level, [-a, 0], [a, 0], '临街立面')
      const side = this.wall(level, [-a, -d], [-a, 0], '西墙')
      const back = this.wall(level, [a, -d], [-a, -d], '后院立面')
      const right = this.wall(level, [a, 0], [a, -d], '东墙')
      for (const edge of [-1, 1])
        this.box(
          level,
          '外墙角板',
          edge * (a - 0.058),
          0,
          0.11,
          0.19,
          3.1,
          0.105,
          'preset-softwhite',
        )
      this.box(level, '檐下饰带', 0, 2.92, 0.115, w + 0.16, 0.18, 0.135, 'preset-softwhite')
      if (!level.level) {
        this.door(front, a + door)
        this.box(level, '门楣', door, 2.29, 0.12, 1.42, 0.14, 0.19, 'preset-softwhite')
        for (const edge of [-1, 1])
          this.box(
            level,
            '门套',
            door + edge * 0.618,
            0.08,
            0.12,
            0.11,
            2.23,
            0.13,
            'preset-softwhite',
          )
      }
      for (const f of [-0.76, -0.37, 0, 0.37, 0.76]) {
        if (f === 0 && !level.level) continue
        const cx = a * f + (i === 1 && !level.level && f === -0.37 ? -0.38 : 0)
        const win = sunset ? (i === 1 ? 1.89 : 1.46) : i === 1 ? 1.46 : 1.15
        this.window(front, cx + a, win)
        if (sunset) continue
        this.box(level, '窗台板', cx, 0.755, 0.156, win + 0.22, 0.085, 0.21, 'preset-softwhite')
        this.box(level, '窗楣', cx, 2.44, 0.126, win + 0.18, 0.104, 0.155, 'preset-softwhite')
        if (i !== 0 && f !== 0)
          for (const dir of [-1, 1])
            this.box(
              level,
              '百叶窗板',
              cx + dir * (i === 1 ? 0.94 : 0.77),
              0.8,
              0.126,
              0.29,
              1.68,
              0.08,
              i === 2 ? 'preset-forest' : 'wood-woodfine13',
            )
      }
      for (const k of [0.26, 0.66]) this.window(side, k * d)
      if (level.level) this.window(right, d * 0.72)
      for (const f of [0.2, 0.46, 0.8]) {
        if ((sunset || cedar) && f === 0.46 && !level.level) this.door(back, w * 0.5, 1.42)
        else this.window(back, f * w)
      }
      if (level === upstairs || !upstairs)
        this.add(
          level,
          CeilingNode.parse({
            name: '平顶天花',
            polygon: [
              [-a, -d],
              [a, -d],
              [a, 0],
              [-a, 0],
            ],
            height: 3.04,
            slots: { surface: lib('preset-softwhite') },
          }),
        )
      if (level.level) {
        this.item(level, 'double-bed', -a + 1.9, -d + 1.26)
        this.item(level, 'bedside-table', -a + 0.68, -d + 0.44)
        this.item(level, 'bookshelf', -a + 0.33, -3, Math.PI / 2)
        this.item(level, 'lounge-chair', -a + 2, -1.55, 2.6)
        this.item(level, 'rectangular-carpet', -a + 1.95, -d + 2.73)
        this.item(level, 'bedside-table', -a + 3.13, -d + 0.44)
        this.item(level, 'small-indoor-plant', -a + 3.13, -d + 0.44, 0, 0.51)
        this.item(level, 'office-table', 1.4, -d + 0.47)
        this.item(level, 'office-chair', 1.63, -d + 1.31, Math.PI)
        this.item(level, 'table-lamp', 0.98, -d + 0.44, 0.35, 0.78)
        this.item(level, 'floor-lamp', -a + 0.66, -1.24)
        this.item(level, 'picture', -a + 0.142, -d * 0.54, Math.PI / 2, 1.19)
      }
    }
    if (upstairs) {
      const stair = this.add(
        floor,
        StairNode.parse({
          name: '直跑楼梯',
          position: [a - 0.96, 0.01, -1.58],
          rotation: Math.PI,
          fromLevelId: floor.id,
          toLevelId: upstairs.id,
          slabOpeningMode: 'destination',
          stepCount: 18,
          width: 1.28,
          railingMode: 'left',
        }),
      )
      this.add(
        stair,
        StairSegmentNode.parse({ width: 1.28, length: 4.52, height: 3.1, stepCount: 18 }),
      )
    }
    this.roof(
      upstairs ?? floor,
      '主屋顶',
      [0, 3.1, -d / 2],
      {
        width: w,
        depth: d,
        roofType: sunset ? (i === 1 ? 'shed' : 'hip') : i === 2 ? 'hip' : 'gable',
        pitch: h.pitch,
      },
      'main',
    )
    if (i === 0 && upstairs && !sunset) {
      this.roof(
        upstairs!,
        '前山墙',
        [-2.76, 3.1, -1.58],
        { width: 3.58, depth: 4.05, rotation: Math.PI / 2, pitch: 43, roofType: 'gable' },
        'accent',
      )
      for (let row = 0; row < 5; row++)
        this.box(
          upstairs!,
          '阁楼通风格栅',
          -2.76,
          3.61 + row * 0.09,
          0.28,
          0.66 - row * 0.038,
          0.054,
          0.07,
          'preset-charcoal',
        )
    }
    this.slab(floor, '车库地面', gx, -1, 4.34, 7, 'concrete-polished')
    const garage = this.wall(floor, [gx - 2.17, 2.5], [gx + 2.17, 2.5], '车库立面')
    this.door(garage, 2.17, 3.49, true)
    this.box(floor, '车库门楣', gx, 2.46, 2.638, 3.84, 0.16, 0.17, 'preset-softwhite')
    for (const edge of [-1, 1])
      this.box(
        floor,
        '车库门套',
        gx + edge * 1.83,
        0.035,
        2.63,
        0.16,
        2.45,
        0.145,
        'preset-softwhite',
      )
    this.wall(floor, [gx + 2.17, 2.5], [gx + 2.17, -4.5], '车库东墙')
    this.wall(floor, [gx + 2.17, -4.5], [gx - 2.17, -4.5], '车库后墙')
    this.wall(floor, [gx - 2.17, -4.5], [gx - 2.17, 2.5], '车库西墙')
    this.roof(
      floor,
      '车库屋顶',
      [gx, 3.1, -1],
      {
        width: 7,
        depth: 4.34,
        pitch: sunset ? h.pitch : 32,
        rotation: Math.PI / 2,
        roofType: lot.shape,
      },
      'garage',
    )
    const narrow = i === 2 && !cedar
    const pw = narrow ? 3.1 : w - 0.44
    this.slab(floor, '门廊地板', 0, 1.11, pw + 0.26, 2.19, 'wood-woodplank19', 0.075)
    this.roof(
      floor,
      '门廊',
      [0, 2.69, 1.12],
      {
        width: 2.12,
        depth: pw,
        rotation: Math.PI / 2,
        pitch: sunset ? 9 : cedar && i === 0 ? 21 : narrow ? 29 : 11,
        roofType: sunset ? 'hip' : narrow || (cedar && i === 0) ? 'gable' : 'hip',
        wallShell: 'omit',
        wallHeight: 0.16,
      },
      'canopy',
    )
    const cols = narrow ? [-1.35, 1.35] : [-pw / 2 + 0.14, -1.17, 1.17, pw / 2 - 0.14]
    const supports = cols.map((cx, j) => {
      const col = this.add(
        floor,
        ColumnNode.parse({
          name: '门廊柱 ' + (j + 1),
          position: [cx, 0.075, 2],
          crossSection: (i === 2 && !cedar) || (sunset && !i) ? 'round' : 'square',
          height: 2.65,
          width: 0.22,
          depth: 0.22,
          radius: 0.125,
          capitalHeight: 0.16,
          baseHeight: 0.28,
          slots: { shaft: lib('preset-softwhite') },
        }),
      )
      if (cedar) {
        this.box(floor, '砖砌柱墩', cx, 0.075, 2, 0.44, 0.72, 0.44, 'flooring-rusticbrick')
        this.box(floor, '柱墩压顶', cx, 0.795, 2, 0.51, 0.09, 0.51, 'preset-softwhite')
      }
      const path = layoutOnHost(
        this.nodes as unknown as Record<string, AnyNode>,
        col.id,
        false,
        cedar ? 0.84 : 0,
      )
      this.light(floor, 'column', col.name!, path.points, {
        anchors: path.anchors,
        quickMount: 'column',
        bulbSize: path.bulbSize,
        surfaceTargets: [col.id],
        orientation: 'tangent',
        cableJitter: 0,
      })
      return col
    })
    if (i === 0 && !sunset) {
      for (const sign of [-1, 1]) {
        const x1 = 1.27,
          x2 = pw / 2 - 0.26
        for (const y of [0.23, 0.953])
          this.box(
            floor,
            '门廊扶手',
            (sign * (x1 + x2)) / 2,
            y,
            2,
            x2 - x1,
            0.075,
            0.098,
            'preset-softwhite',
          )
        for (let k = 1; k <= 13; k++)
          this.box(
            floor,
            '栏杆',
            sign * (x1 + ((x2 - x1) * k) / 14),
            0.29,
            2,
            0.042,
            0.685,
            0.042,
            'preset-softwhite',
          )
      }
    }
    const porch = cols.map((cx): Vec => [cx, 2.55, 2.14])
    this.light(floor, 'porch', '门廊 S14', porch, {
      curve: 'sag',
      sag: 0.29,
      anchors: supports.map((s, j) => ({
        index: j,
        nodeId: s.id,
        localPosition: [0, 2.475, 0.14],
        referencePosition: porch[j]!,
      })),
    })
    this.slab(floor, '车道', gx, 7.38, 4.09, 9.76, 'concrete-plate', 0.021)
    this.slab(floor, '入户步道', door, 7.22, 1.55, 10.04, 'concrete-plate', 0.024)
    this.slab(
      floor,
      '前院草坪',
      0,
      -0.35,
      21.98,
      25.7,
      seasonalLawns[this.plan.season]!,
      0.002,
      'lawn',
    )
    this.slab(floor, '人行道', 0, 12.9, 22, 1.3, 'concrete-plate', 0.041)
    this.slab(floor, district.name + '路面', 0, 16.6, 22, 6.1, 'preset-charcoal', 0.005)
    for (const sign of [-1, 1]) {
      const bx = gx + sign * 2.13
      this.light(
        floor,
        'path',
        sign === 1 ? '车道右侧' : '车道左侧',
        [
          [bx, 0.13, 2.99],
          [bx, 0.13, 12.14],
        ],
        { spacing: 0.38 },
      )
      const k = door + sign * 0.86
      this.light(
        floor,
        'path',
        sign === 1 ? '步道右侧' : '步道左侧',
        [
          [k, 0.13, 2.31],
          [k, 0.13, 12.14],
        ],
        { spacing: 0.32 },
      )
    }
    this.box(floor, '路缘石', -5.49, 0.028, 13.54, 10.98, 0.093, 0.16, 'concrete-plate')
    this.box(floor, '路缘石', 5.49, 0.028, 13.54, 10.98, 0.093, 0.16, 'concrete-plate')
    this.tree(floor, -7.6, 6.52, i === 2 ? 'aspen' : 'oak', 6.9, 42)
    this.tree(floor, -8.51, -3, 'pine', 8.2, 7)
    this.tree(floor, -3.5, 4.43, 'pine', 3.35, 7)
    for (let j = 0; j < 8; j++)
      this.tree(
        floor,
        (j < 4 ? -5.01 : 1.85) + (j % 4) * 0.94,
        2.96,
        'bush',
        0.81 + (j % 3) * 0.1,
        15,
      )
    if (cedar || sunset) this.yard(floor, d, sunset)
    else
      for (const cx of [-9, -4, 1.7, 7.8])
        this.tree(floor, cx, -10.54, 'pine', 7 + ((cx + 10) % 3), 7)
    this.light(
      floor,
      'tree',
      '前院松树 · 螺旋缠绕',
      [
        [0, 0, 0],
        [0, 2, 0],
      ],
      {
        position: [-3.5, 0.46, 4.43],
        mode: 'wrap',
        height: 2.76,
        radius: 1.05,
        topRadius: 0.14,
        turns: 11,
        cableJitter: 0.075,
        spacing: 0.11,
      },
    )
    this.light(
      floor,
      'tree',
      '行道树 · 树干',
      [
        [0, 0, 0],
        [0, 2, 0],
      ],
      {
        position: [-7.6, 0.11, 6.52],
        mode: 'wrap',
        height: 2.3,
        radius: 0.32,
        topRadius: 0.23,
        turns: 17,
        cableJitter: 0.019,
        spacing: 0.115,
      },
    )
    this.item(floor, 'sofa', -2.39, -4.41)
    this.item(floor, 'rectangular-carpet', -2.39, -2.64)
    this.item(floor, 'coffee-table', -2.39, -2.62, 0, 0.065)
    this.item(floor, 'indoor-plant', -a + 0.66, -0.87)
    this.item(floor, 'floor-lamp', -4.13, -4.46)
    this.item(floor, 'kitchen', -2.62, -d + 0.57)
    this.item(floor, 'dining-table', 1.1, -5.67)
    this.item(floor, 'small-indoor-plant', 1.12, -5.68, 0, 0.73)
    this.item(floor, 'ceiling-lamp', 1.12, -5.68, 0, 2.13)
    this.item(floor, 'tv-stand', -2.44, -0.34, Math.PI)
    this.item(floor, 'television', -2.44, -0.34, Math.PI, 0.37)
    this.item(floor, 'lounge-chair', 1, -2.46, Math.PI / 2)
    for (const sign of [-1, 1])
      for (const dx of [-0.55, 0.55])
        this.item(floor, 'dining-chair', 1.1 + dx, -5.67 + sign * 0.82, sign === 1 ? Math.PI : 0)
    this.model(floor, 'potted', [door - 0.98, 0.082, 0.84])
    this.model(
      floor,
      'wreath',
      [door, 1.54, 0.17],
      -Math.PI / 2,
      { festival: 1 },
      lot.festival === 1,
    )
    for (const f of [1, 2, 3]) {
      const key = f === 1 ? 'lawn1' : f === 2 ? 'lawn2' : 'lawn3'
      const at: Vec = [2.94, 0.03, 7.74]
      const origin = oak.assets[key].position
      this.model(floor, key, at, 0, { festival: f }, lot.festival === f)
      for (const wire of oak.lights.filter((w) => w.group === [0, 66, 73, 80][f])) {
        const points = wire.points
          .filter((p) => f !== 3 || p[2]! > 6)
          .map((p) => p.map((value, k) => value + at[k]! - origin[k]!))
        if (points.length > 1)
          this.light(
            floor,
            'holiday',
            '草坪饰灯',
            points,
            {
              visible: lot.festival === f,
              count: points.length,
              distribution: 'count',
              mountsAtPoints: true,
              cableVisible: false,
            },
            { festival: f },
          )
      }
    }
    // The imported distant shell starts inside the extended backyard lots.
    if (district.key === 'maple' && i === (this.plan.onlyLot ?? 0)) this.model(floor, 'horizon')
    if (cedar || sunset) {
      for (const x of [-9.3, -3, 3.6, 9.3])
        this.tree(floor, x, cedar ? -26.7 : -23.1, 'pine', 7 + Math.cos(x), 16 + i)
    }
    if (i === 0) this.model(floor, 'camaro', [gx, 0.036, 6.78])
    if (i === 1 && !cedar) this.model(floor, 'pavilion', [-7.98, 0.04, 1.12])
  }
  oak() {
    const floor = this.building('橡树庄园'),
      setting = this.plan.lots[0]!
    const hosts = new Map<Asset, ReturnType<typeof ItemNode.parse>>()
    const owner: Partial<Record<number, Asset>> = {
      2: 'roof',
      3: 'roof',
      4: 'hip',
      5: 'gable',
      6: 'stageRoof',
      7: 'base',
      47: 'fence',
      100: 'base',
      104: 'landscape',
    }
    for (const key of Object.keys(oak.assets) as Asset[]) {
      if (key === 'horizon') continue
      const match = key.match(/^(?:inside|trim|lawn)([123])$/)
      const festival = match
        ? Number(match[1])
        : key.startsWith('wreath')
          ? 1
          : key === 'everyday'
            ? 0
            : key === 'bunting'
              ? 3
              : undefined
      const shape = key === 'hip' || key === 'gable' ? key : undefined
      hosts.set(
        key,
        this.model(
          floor,
          key,
          undefined,
          0,
          { role: key, festival, shape },
          (shape === undefined || setting.shape === shape) &&
            (festival === undefined || setting.festival === festival),
        ),
      )
    }
    for (const wire of oak.lights) {
      const shape = wire.group === 4 ? 'hip' : wire.group === 5 ? 'gable' : undefined
      const dots = 'dots' in wire && wire.dots
      const festival = 'festival' in wire ? wire.festival : undefined
      // The survey contains absolute bulb centres. Bind each ordered run
      // to its physical model so moving it preserves the original winding.

      const key = owner[wire.group]
      const host = key && !dots ? hosts.get(key) : undefined
      this.light(
        floor,
        wire.channel as Channel,
        wire.label,
        wire.points,
        {
          mountsAtPoints: true,
          ...(host
            ? {
                surfaceTargets: [host.id],
                anchors: wire.points.map(([x, y, z], index) => ({
                  index,
                  nodeId: host.id,
                  referencePosition: [x!, y!, z!],
                  localPosition: [
                    x! - host.position[0],
                    y! - host.position[1],
                    z! - host.position[2],
                  ],
                })),
              }
            : {}),
          count: wire.points.length,
          distribution: 'count',
          drop: 0,
          arrangement: 'direct',
          cableVisible: !dots,
          ...(dots ? { bulbSize: 0.027 } : {}),
          visible:
            (!shape || setting.shape === shape) &&
            (festival === undefined || festival === setting.festival),
        },
        { shape, festival },
      )
    }
  }
}
export function buildHomes(plan: Plan) {
  const builder = new SetBuilder(structuredClone(plan))
  if (plan.kind === 'oak') builder.oak()
  else {
    for (const i of activeLots(plan)) builder.house(i)
  }
  return {
    nodes: builder.nodes,
    rootNodeIds: [builder.site.id],
  }
}

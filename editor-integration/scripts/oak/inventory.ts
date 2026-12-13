import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { type OakScene, oakAssembly, oakScenes } from '../../apps/editor/lib/backlot/oak-scenes'
import { builtinRecords } from '../../apps/editor/lib/model-assets/builtins'
import { looks, oakPublic, oakSources } from '../../apps/editor/lib/model-assets/oak-library'
import { categoryPathLabel, initialTaxonomy } from '../../apps/editor/lib/model-assets/taxonomy'

const out = process.argv[2]
if (!out) throw Error('请提供清单目录')
mkdirSync(out, { recursive: true })
function csv(file: string, rows: (string | number)[][]) {
  const quote = (v: string | number) => `"${String(v).replaceAll('"', '""')}"`
  writeFileSync(
    join(out, file),
    `\uFEFF${rows.map((r) => r.map(quote).join(',')).join('\r\n')}\r\n`,
  )
}
const usage = new Map<string, string[]>()
const scenes: (string | number)[][] = [
  [
    '场景',
    '分类',
    '编号',
    '原始实例',
    '可替换物件',
    '墙',
    '门',
    '窗',
    '天花板',
    '树与灌木',
    '花',
    '草',
    '灯串',
    '场景材质',
  ],
]
for (const { name, key, section } of oakScenes) {
  const source: OakScene = JSON.parse(
    readFileSync(
      join(import.meta.dir, '../../apps/editor/public/backlot/oak/parts', `${key}.json`),
      'utf8',
    ),
  )
  for (const item of source.items) {
    const used = usage.get(item.key) ?? []
    used.push(name)
    usage.set(item.key, used)
  }
  const graph = oakAssembly(key, source, builtinRecords)
  const all = Object.values(graph.nodes)
  const counts = [
    'item',
    'wall',
    'door',
    'window',
    'ceiling',
    'trees:tree',
    'trees:flower',
    'trees:grass',
    'xiaohai:string-light',
  ].map((t) => all.filter((n) => n.type === t).length)
  scenes.push([
    name,
    section,
    key,
    source.items.length,
    ...counts,
    Object.keys(graph.materials ?? {}).length,
  ])
}
const catalog: (string | number)[][] = [
  [
    '中文名',
    '分类',
    '单件库处理',
    '原编号',
    '共用模型编号',
    '对应款式',
    '组合引用次数',
    '涉及场景数',
    '场景名称',
  ],
]
const listed = new Set(oakPublic.map((r) => r.id))
for (const [key, r] of oakSources) {
  const canonical = looks[key]?.key ?? key
  const base = oakSources.get(canonical)!
  const used = usage.get(key) ?? []
  const names = new Set(used)
  const state =
    canonical !== key
      ? '共用几何，按原外观引用'
      : listed.has(r.id)
        ? '上架单件'
        : used.length
          ? '组合内部或原生构件'
          : '留作兼容'
  catalog.push([
    r.metadata.name,
    categoryPathLabel(initialTaxonomy.nodes, r.metadata.category),
    state,
    key,
    canonical,
    base.metadata.name,
    used.length,
    names.size,
    [...names].join('、'),
  ])
}
csv('资产逐件盘点.csv', catalog)
csv('组合逐景验收.csv', scenes)

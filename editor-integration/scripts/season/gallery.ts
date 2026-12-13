import { readFileSync, writeFileSync } from 'node:fs'
import sets from '../../apps/editor/lib/backlot/season-sets.json'
import catalog from '../../apps/editor/lib/model-assets/season.json'
import { initialTaxonomy } from '../../apps/editor/lib/model-assets/taxonomy'

const topics = new Map(initialTaxonomy.nodes.map((n) => [n.id, n.name]))
const items = [
  ...sets.map((row) => ({
    key: row.key,
    name: row.name,
    section: row.section,
    detail: '可拆组合',
    tags: row.info,
  })),
  ...catalog.map((row) => ({
    key: row.key,
    name: row.metadata.name,
    section: topics.get(row.metadata.category)!,
    detail: `${row.facts.dimensions.map((n) => Math.round(n * 1000) / 10).join(' × ')} 厘米`,
    tags: row.metadata.tags.join(' '),
  })),
]
const buttons = ['全部', ...new Set(items.map((o) => o.section))]
const body = items
  .map((o) => {
    const img = readFileSync(`apps/editor/public/backlot/season/${o.key}.webp`).toString('base64')
    return `<button class="tile" data-section="${o.section}" data-tags="${o.tags}"><img loading="lazy" src="data:image/webp;base64,${img}" alt="${o.name}"><small>${o.section}</small><b>${o.name}</b><span>${o.detail}</span></button>`
  })
  .join('')
writeFileSync(
  '../outputs/season/资产图册.html',
  `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>栎庭 · 新增资产图册</title>
<style>
*{box-sizing:border-box}body{margin:0 auto;background:#f4f3ee;color:#25362f;font:16px system-ui;max-width:1520px;padding:30px 4vw}h1{font-weight:600;margin:0 0 6px;letter-spacing:.04em}p,span{color:#686a62}input,button{font:inherit;border:none;color:inherit;background:white;padding:8px 14px;border-radius:8px}button{cursor:pointer}nav,main,header{display:flex;flex-wrap:wrap;gap:7px}header{justify-content:space-between;align-items:center}nav{margin-bottom:24px;font-size:14px}nav button.on{background:#25493b;color:white}main{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(200px,42vw),1fr));gap:16px}.tile{text-align:left;padding:10px 10px 16px}.tile:hover{box-shadow:0 4px 18px #25362f23}img{display:block;width:100%;object-fit:contain;aspect-ratio:1;background:#eeeee9;border-radius:5px}b,small,span{display:block;margin:4px 5px}small{color:#587566;margin-top:12px}span{font-size:13px}dialog{border:none;border-radius:14px;max-width:92vw;color:#25362f}dialog::backdrop{background:#142019aa}dialog img{width:min(440px,75vw)}output{padding-left:8px}button[hidden]{display:none}
</style>
<header><h1>栎庭 · 新增资产</h1><input type="search" aria-label="搜索" placeholder="搜索名称、节日或位置"></header>
<p>${catalog.length} 件单品 · ${sets.length} 组场景　尺寸按宽、高、深排列<output></output></p>
<nav>${buttons.map((n) => `<button>${n}</button>`).join('')}</nav>
<main>${body}</main><dialog></dialog>
<script>
const q=document.querySelector('input'),d=document.querySelector('dialog'),cards=[...document.querySelectorAll('.tile')],nav=[...document.querySelectorAll('nav button')]
let active=nav[0]
function update(){let n=0;nav.forEach(b=>b.classList.toggle('on',b===active));cards.forEach(c=>{c.hidden=(active!==nav[0]&&active.innerText!==c.dataset.section)||!(c.textContent+c.dataset.tags).includes(q.value.trim());if(!c.hidden)n++});document.querySelector('output').value='显示 '+n+' 项'}
nav.forEach(b=>b.onclick=()=>{active=b;q.value='';update()});q.oninput=update
cards.forEach(c=>c.onclick=()=>{d.replaceChildren(...Array.from(c.children,e=>e.cloneNode(true)));d.showModal()});d.onclick=()=>d.close();update()
</script></html>`,
)
const credits = catalog.flatMap((o) =>
  o.origin
    ? [
        `| ${o.metadata.name} | [${o.origin.id}](https://polyhaven.com/a/${o.origin.id}) | ${o.origin.authors.join('、')} |`,
      ]
    : [],
)
writeFileSync(
  'scripts/season/SOURCES.md',
  `# 外部模型来源\n\n共 ${credits.length} 个 [Poly Haven CC0 资产](https://polyhaven.com/license)。导入时使用 Blender，保留模型贴图，按用途调整比例、朝向、原点与材质槽。成排的标本只保留独立单件。\n\n| 显示名 | 原作 | 作者 |\n|---|---|---|\n${credits.join('\n')}\n`,
)

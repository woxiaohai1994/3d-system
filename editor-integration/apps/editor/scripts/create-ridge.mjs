import { courtyardScene } from '../lib/backlot/courtyard'
import { ridge } from '../lib/backlot/ridge'

const graph = courtyardScene([{ name: 'E · 雪松岭', x: 4.6, home: ridge }])
const origin = new URL(process.argv[2] ?? 'http://127.0.0.1:3002').origin
const response = await fetch(origin + '/api/scenes', {
  method: 'POST',
  headers: { origin, 'Content-Type': 'application/json' },
  body: JSON.stringify({ name: '雪松岭 · 错层双车库与侧库', graph }),
})
if (!response.ok) throw Error(await response.text())
console.log(origin + '/scene/' + (await response.json()).id + '?library=courtyard&view=street')

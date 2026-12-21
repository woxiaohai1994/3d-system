// Always create a separate editable scene. Never replace a saved user scene.
import { courtyardScene } from '../lib/backlot/courtyard'
const origin = new URL(process.argv[2] ?? 'http://127.0.0.1:3002').origin
const response = await fetch(origin + '/api/scenes', {
  method: 'POST',
  headers: { origin, 'Content-Type': 'application/json' },
  body: JSON.stringify({ name: '住宅组合 · 松径与红枫', graph: courtyardScene() }),
})
if (!response.ok) throw Error(await response.text())
console.log(origin + '/scene/' + (await response.json()).id + '?library=courtyard&view=both')

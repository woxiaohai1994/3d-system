import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'

const studio = import.meta.dir
export async function buildPage() {
  const bundle = await Bun.build({
    entrypoints: [join(studio, 'app.ts')],
    target: 'browser',
    minify: true,
    plugins: [{
      name: 'studio-three',
      setup(builder) {
        builder.onResolve({ filter: /^three$/ }, () => ({ path: Bun.resolveSync('three', studio) }))
      },
    }],
  })
  if (!bundle.success) throw new AggregateError(bundle.logs, '网页构建失败')
  const [template, css, mark, license, script] = await Promise.all([
    readFile(join(studio, 'studio.html'), 'utf8'),
    readFile(join(studio, 'studio.css'), 'utf8'),
    readFile(join(studio, 'mark.svg')),
    readFile(join(studio, 'node_modules/three/LICENSE'), 'utf8'),
    bundle.outputs[0].text(),
  ])
  const html = template
    .replaceAll('"/mark.svg"', '"data:image/svg+xml;base64,' + mark.toString('base64') + '"')
    .replace('<link rel="stylesheet" href="/studio.css">', () => '<style>' + css + '</style>')
    .replace('<script type="module" src="/app.js"></script>', () =>
      '<script type="module">' + script.replace(/<\/script/gi, '<\\/script') + '</script>')
    .replace('</head>', () => '<!-- Three.js\n' + license.replaceAll('--', '—') + '\n-->\n</head>')
  // Existing local sessions serve this entry from disk, so a rebuild can be
  // picked up with a refresh while earlier exports continue in their own tab.
  await writeFile(join(studio, 'index.html'), html)
  return { html, script }
}

if (import.meta.main) {
  const { html } = await buildPage()
  const out = resolve(studio, '../outputs/light-studio')
  await mkdir(out, { recursive: true })
  await writeFile(join(out, '灯效工作台.html'), html)
}

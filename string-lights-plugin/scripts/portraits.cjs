const { chromium } = require('playwright'),
  fs = require('fs')
;(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true })
  try {
    const page = await browser.newPage()
    page.on('pageerror', (e) => console.error(e))
    await page.setContent('<body></body>')
    await page.addScriptTag({ path: process.argv[2] })
    for (const key of [
      'mini',
      'c6',
      's14',
      'c9-facet',
      'c9-clear',
      'c9-frost',
      'c9-clear-pin',
      'c9-facet-clip',
      'c9-clear-clip',
      'c9-frost-clip',
      'c9-facet-pin',
      'c9-frost-pin',
    ]) {
      for (const size of [256, 800]) {
        const img = await page.evaluate(
          ([key, size]) => window.draw(key, size, size === 256),
          [key, size],
        )
        fs.writeFileSync(
          (size === 256
            ? '../editor-integration/apps/editor/public/lamps/'
            : process.argv[3] + '/') +
            key +
            '.webp',
          Buffer.from(img.split(',')[1], 'base64'),
        )
      }
    }
  } finally {
    await browser.close()
  }
})()

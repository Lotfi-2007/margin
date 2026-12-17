// Dev helper: renders a built renderer route offscreen and saves a PNG.
// Usage: npx electron scripts/snap.cjs "/dev-sketch?theme=sketchbook" out.png [width] [height] [waitMs]
const { app, BrowserWindow } = require('electron')
const { join } = require('path')
const { writeFileSync } = require('fs')

const [route = '/dev-sketch', outFile = 'snap.png', w = '520', h = '480', wait = '2500'] = process.argv.slice(2)

app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: +w, height: +h, x: -6000, y: 0, show: true, skipTaskbar: true, frame: false, webPreferences: { backgroundThrottling: false, preload: join(__dirname, 'mock-preload.cjs'), sandbox: false } })
  win.webContents.on('console-message', (_e, _l, msg) => console.log('[renderer]', msg))
  await win.loadFile(join(__dirname, '../out/renderer/index.html'), { hash: route })
  await new Promise((r) => setTimeout(r, +wait))
  const img = await win.webContents.capturePage()
  writeFileSync(outFile, img.toPNG())
  console.log('saved', outFile)
  app.quit()
})

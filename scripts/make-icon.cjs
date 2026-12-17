// Renders Margin's icon (an original pencil-squiggle mark) to build/icon.png and resources/icon.png.
const { app, BrowserWindow } = require('electron')
const { writeFileSync } = require('fs')
const { join } = require('path')

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
  <rect x="24" y="24" width="464" height="464" rx="112" fill="#141414"/>
  <rect x="24" y="24" width="464" height="464" rx="112" fill="none" stroke="#2a2a2a" stroke-width="6"/>
  <path d="M120 318 C 160 220, 205 214, 222 276 S 290 372, 318 270 S 372 168, 396 214"
        fill="none" stroke="#f4efe2" stroke-width="34" stroke-linecap="round" stroke-linejoin="round"/>
  <circle cx="392" cy="150" r="30" fill="#e8952b"/>
  <path d="M112 384 L 400 384" stroke="#e8952b" stroke-width="10" stroke-linecap="round" stroke-dasharray="2 26"/>
</svg>`

app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 512, height: 512, show: false, transparent: true, frame: false, webPreferences: { offscreen: true } })
  win.webContents.setFrameRate(10)
  let done = false
  win.webContents.on('paint', (_e, _dirty, image) => {
    if (done || image.isEmpty()) return
    const size = image.getSize()
    if (size.width < 256) return
    done = true
    writeFileSync(join(__dirname, '../build/icon.png'), image.resize({ width: 512, height: 512 }).toPNG())
    writeFileSync(join(__dirname, '../resources/icon.png'), image.resize({ width: 64, height: 64 }).toPNG())
    console.log('icon written', size.width, size.height)
    app.quit()
  })
  setTimeout(() => { if (!done) { console.log('timeout'); app.exit(1) } }, 15000)
  await win.loadURL('data:text/html,' + encodeURIComponent(`<html><body style="margin:0;background:transparent;overflow:hidden">${svg}</body></html>`))
})

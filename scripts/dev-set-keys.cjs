// Dev helper: stores API keys from env vars into Margin's encrypted key store (same format as SettingsStore).
// Usage: MARGIN_DEEPSEEK_KEY=... MARGIN_DEEPGRAM_KEY=... npx electron scripts/dev-set-keys.cjs
const { app, safeStorage } = require('electron')
const { join } = require('path')
const { mkdirSync, writeFileSync, readFileSync, existsSync } = require('fs')

app.setName('Margin')
app.whenReady().then(() => {
  const dir = app.getPath('userData')
  mkdirSync(dir, { recursive: true })
  const file = join(dir, 'keys.bin')
  let keys = {}
  if (existsSync(file)) {
    try { keys = JSON.parse(safeStorage.decryptString(readFileSync(file))) } catch {}
  }
  if (process.env.MARGIN_DEEPSEEK_KEY) keys.deepseek = process.env.MARGIN_DEEPSEEK_KEY.trim()
  if (process.env.MARGIN_DEEPGRAM_KEY) keys.deepgram = process.env.MARGIN_DEEPGRAM_KEY.trim()
  writeFileSync(file, safeStorage.encryptString(JSON.stringify(keys)))
  console.log('stored keys:', Object.keys(keys).join(', '), 'in', dir)
  app.quit()
})

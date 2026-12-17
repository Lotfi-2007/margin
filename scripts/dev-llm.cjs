// Dev helper: one DeepSeek chat call with the key from Margin's encrypted store (the key is never printed).
// Usage: npx electron scripts/dev-llm.cjs <systemFile> <userFile> <outFile> [model=deepseek-flash] [effort=low] [maxTokens=16000]
const { app, safeStorage } = require('electron')
const { join } = require('path')
const { readFileSync, writeFileSync } = require('fs')

const [systemFile, userFile, outFile, model = 'deepseek-flash', effort = 'low', maxTokens = '16000'] = process.argv.slice(2)

app.setName('Margin')
app.whenReady().then(async () => {
  try {
    const keys = JSON.parse(safeStorage.decryptString(readFileSync(join(app.getPath('userData'), 'keys.bin'))))
    if (!keys.deepseek) throw new Error('no DeepSeek key stored')
    const t0 = Date.now()
    const res = await fetch('https://api.deepseek.com/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${keys.deepseek}` },
      body: JSON.stringify({
        model,
        reasoning_effort: effort,
        max_tokens: Number(maxTokens),
        messages: [
          { role: 'system', content: readFileSync(systemFile, 'utf8') },
          { role: 'user', content: readFileSync(userFile, 'utf8') }
        ]
      })
    })
    const j = await res.json()
    if (!res.ok) throw new Error(`${res.status}: ${j?.error?.message ?? 'request failed'}`)
    writeFileSync(outFile, j.choices[0].message.content ?? '')
    console.log(`saved ${outFile} in ${Date.now() - t0} ms, usage ${JSON.stringify(j.usage)}`)
  } catch (e) {
    console.error('failed:', e.message)
    process.exitCode = 1
  }
  app.quit()
})

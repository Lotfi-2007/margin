import { app, BrowserWindow, screen } from 'electron'
import { readFileSync, writeFileSync } from 'fs'
import { captureScreen } from './win/capture'
import { submit } from './conductor'
import { buildScreenContext, prefetchContext } from './ask/context'
import { getHelper, getSettings } from './services'
import { prepareScreen, runPointer } from './ask/pointer'
import { streamWithStallGuard } from './ai/budget'
import { streamChat } from './ai/deepseek'

/**
 * Development-only automation (never runs in a packaged build):
 *   --dev-ask="question"   ask after startup, with a screenshot
 *   --dev-agent            send the question to an agent instead
 *   --dev-snap=out.png     after --dev-wait ms (default 12000), save every non-pill window and quit
 */
export function runDevHooks(): void {
  const arg = (name: string): string | undefined =>
    process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3)
  const pointQs = arg('dev-point')
  const groundIn = arg('dev-ground-in')
  if (pointQs && groundIn) {
    // Replay a saved screen (from --dev-ground) through the pointer agent, offline from the live screen.
    setTimeout(async () => {
      const d = JSON.parse(readFileSync(`${groundIn}.json`, 'utf8'))
      const jpegBase64 = readFileSync(`${groundIn}.jpg`).toString('base64')
      const display = { ...screen.getPrimaryDisplay(), ...d.display }
      const shot = { jpegBase64, display, width: d.shot.w, height: d.shot.h, cursor: { x: 500, y: 500 } }
      const ctx = {
        text: d.text,
        image: { type: 'image_url' as const, image_url: { url: `data:image/jpeg;base64,${jpegBase64}`, detail: 'high' as const } },
        foregroundTitle: '',
        elements: d.elements,
        words: d.words
      }
      const key = getSettings().getKey('deepseek')!
      const prep = prepareScreen(shot, ctx)
      if (prep.sheetJpegBase64) writeFileSync(`${groundIn}-sheet.jpg`, Buffer.from(prep.sheetJpegBase64, 'base64'))
      writeFileSync(`${groundIn}-tagged.jpg`, Buffer.from(prep.taggedJpegBase64, 'base64'))
      const questions = pointQs.split('|')
      await Promise.all(
        questions.map(async (q, i) => {
          const marks: unknown[] = []
          const t0 = Date.now()
          const raw = await runPointer({
            stream: (o) => streamWithStallGuard(streamChat, o),
            base: { key, model: 'deepseek-flash', effort: 'none' },
            question: q,
            prior: '',
            shot,
            ctx,
            onMark: (m) => marks.push(m),
            debug: (msg) => console.log(`[dev] ${q} :: ${msg}`)
          })
          writeFileSync(`${groundIn}-point-${i}.json`, JSON.stringify({ q, raw, marks, ms: Date.now() - t0 }, null, 1))
          console.log(`[dev] ${q} -> ${marks.length} marks in ${Date.now() - t0} ms\n${raw}`)
        })
      )
      app.exit(0)
    }, 1500)
    return
  }
  const ground = arg('dev-ground')
  if (ground) {
    // Dump exactly what Margin sees (screenshot + UI elements + OCR words, all 0-1000) to check pointing accuracy.
    setTimeout(async () => {
      const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
      const prefetched = prefetchContext(getHelper(), true, display)
      const shot = await captureScreen(display.id)
      const ctx = await buildScreenContext({ ...shot, prefetched }, getHelper(), true)
      writeFileSync(`${ground}.jpg`, Buffer.from(shot.jpegBase64, 'base64'))
      writeFileSync(`${ground}.json`, JSON.stringify({ displays: screen.getAllDisplays().map((d) => ({ id: d.id, bounds: d.bounds, scaleFactor: d.scaleFactor })), display: { id: display.id, bounds: display.bounds, scaleFactor: display.scaleFactor }, shot: { w: shot.width, h: shot.height }, elements: ctx.elements, words: ctx.words, text: ctx.text }, null, 1))
      console.log(`[dev] ground dump saved to ${ground}.*`)
      app.exit(0)
    }, 2500)
    return
  }
  const question = arg('dev-ask')
  if (!question) return
  const snap = arg('dev-snap')
  const wait = Number(arg('dev-wait') ?? 12000)
  const t0 = Date.now()
  setTimeout(async () => {
    const prefetched = prefetchContext(getHelper(), true, screen.getDisplayNearestPoint(screen.getCursorScreenPoint()))
    const shot = await captureScreen().then((c) => ({ ...c, prefetched })).catch(() => null)
    await prefetched
    console.log(`[dev] asking: ${question}`)
    void submit(question, shot, { forceAgent: process.argv.includes('--dev-agent') })
  }, 1500)
  if (!snap) return
  setTimeout(async () => {
    const wins = BrowserWindow.getAllWindows().filter((w) => w.isVisible() && w.getBounds().height > 60)
    let i = 0
    for (const w of wins) {
      const img = await w.webContents.capturePage()
      const file = snap.replace(/\.png$/, `-${i++}.png`)
      writeFileSync(file, img.toPNG())
      console.log(`[dev] saved ${file} (${w.webContents.getURL().split('#')[1]})`)
    }
    console.log(`[dev] done after ${Date.now() - t0} ms`)
    app.exit(0)
  }, wait)
}

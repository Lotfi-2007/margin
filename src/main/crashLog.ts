import { app } from 'electron'
import { appendFileSync, existsSync, renameSync, statSync } from 'fs'
import { join } from 'path'

/**
 * Writes errors and crashes to margin.log in Margin's data folder (the portable build: "Margin Data"), so a
 * crash on someone's PC leaves a trace that can be read afterwards. Kept small: rolled over at 1 MB.
 */
let file = ''

export function logLine(kind: string, detail: unknown): void {
  try {
    if (!file) file = join(app.getPath('userData'), 'margin.log')
    if (existsSync(file) && statSync(file).size > 1_000_000) renameSync(file, `${file}.old`)
    const text = detail instanceof Error ? `${detail.message}\n${detail.stack ?? ''}` : typeof detail === 'string' ? detail : JSON.stringify(detail)
    appendFileSync(file, `[${new Date().toISOString()}] v${app.getVersion()} ${kind}: ${text}\n`)
  } catch {
    /* logging must never crash the app */
  }
}

export function installCrashLog(): void {
  process.on('uncaughtException', (e) => {
    logLine('uncaught exception', e)
    console.error(e)
  })
  process.on('unhandledRejection', (e) => {
    logLine('unhandled rejection', e)
    console.error(e)
  })
  app.on('render-process-gone', (_e, wc, d) => logLine('window crashed', { url: wc.getURL().split('#')[1], reason: d.reason, exitCode: d.exitCode }))
  app.on('child-process-gone', (_e, d) => logLine('process crashed', { type: d.type, reason: d.reason, exitCode: d.exitCode, name: d.name }))
  const origError = console.error
  console.error = (...args: unknown[]) => {
    origError(...args)
    if (typeof args[0] === 'string' && args[0].startsWith('[margin]')) logLine('error', args.map((a) => (a instanceof Error ? a.message : String(a))).join(' '))
  }
}

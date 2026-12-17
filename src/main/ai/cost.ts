import { mkdirSync, readFileSync, writeFileSync } from 'fs'
import { join } from 'path'
import type { Usage } from './deepseek'
import { DEEPGRAM_USD_PER_MIN, emptyProvider, localDay, type KindSplit, type ProviderId, type ProviderUse, type UsageDay, type UsageKind, type UsageTotals } from '@shared/usage'

/** USD per 1M tokens at PEAK rates; off-peak is half. */
const PRICES: Record<string, { hit: number; miss: number; out: number }> = {
  'deepseek-flash': { hit: 0.006, miss: 0.3, out: 1.2 },
  'deepseek-v4-pro': { hit: 0.044, miss: 1.32, out: 3.96 }
}

/** Peak: 01:00-04:00 and 06:00-10:00 UTC, Monday to Friday. */
export function isPeak(at: Date): boolean {
  const day = at.getUTCDay()
  if (day === 0 || day === 6) return false
  const h = at.getUTCHours()
  return (h >= 1 && h < 4) || (h >= 6 && h < 10)
}

export function costOf(model: string, usage: Usage, at: Date): number {
  const p = PRICES[model] ?? PRICES['deepseek-flash']
  const factor = isPeak(at) ? 1 : 0.5
  const hit = usage.prompt_cache_hit_tokens ?? 0
  const miss = usage.prompt_cache_miss_tokens ?? usage.prompt_tokens - hit
  return ((hit * p.hit + miss * p.miss + usage.completion_tokens * p.out) / 1_000_000) * factor
}

export type { UsageTotals } from '@shared/usage'

/** A little over a year, so the Year view is complete. */
const KEEP_DAYS = 400
/** Hour-by-hour detail is only needed for Today and Yesterday; keep a week of it. */
const KEEP_HOURS_DAYS = 7
const KIND_INDEX: Record<UsageKind, 0 | 1 | 2> = { ask: 0, agent: 1, voice: 2 }

function emptyTotals(at: Date): UsageTotals {
  return { tokensIn: 0, tokensOut: 0, usd: 0, since: at.toISOString(), cacheHit: 0, savedUsd: 0, byKind: { ask: 0, agent: 0, voice: 0 }, byModel: {}, days: [] }
}

/**
 * Running cost totals plus a daily record (split by task and by provider, with hourly detail for the last week),
 * persisted in usage.json.
 */
export class UsageLedger {
  private totalsData: UsageTotals

  constructor(private readonly dir: string, private readonly now: () => Date = () => new Date()) {
    mkdirSync(dir, { recursive: true })
    try {
      // Older files only had the four totals; fill in the rest.
      this.totalsData = { ...emptyTotals(this.now()), ...JSON.parse(readFileSync(this.file, 'utf8')) }
    } catch {
      this.totalsData = emptyTotals(this.now())
    }
  }

  private get file(): string {
    return join(this.dir, 'usage.json')
  }

  /** Today's record, created if needed; old records are trimmed. */
  private today(at: Date): UsageDay {
    const day = localDay(at)
    const days = (this.totalsData.days ??= [])
    let d = days[days.length - 1]
    if (d?.day !== day) {
      d = { day, ask: 0, agent: 0, voice: 0, hours: [], providers: {} }
      days.push(d)
      if (days.length > KEEP_DAYS) days.splice(0, days.length - KEEP_DAYS)
      for (let i = 0; i < days.length - KEEP_HOURS_DAYS; i++) delete days[i].hours
    }
    d.providers ??= {}
    d.hours ??= []
    return d
  }

  private book(at: Date, kind: UsageKind, provider: ProviderId, usd: number, fill: (p: ProviderUse) => void): void {
    const t = this.totalsData
    t.usd += usd
    t.byKind = { ask: 0, agent: 0, voice: 0, ...t.byKind }
    t.byKind[kind] = (t.byKind[kind] ?? 0) + usd
    const d = this.today(at)
    if (kind === 'voice') d.voice = (d.voice ?? 0) + usd
    else d[kind] += usd
    const h = at.getHours()
    while (d.hours!.length <= h) d.hours!.push(0)
    const slot = d.hours![h] || ([0, 0, 0] as KindSplit)
    slot[KIND_INDEX[kind]] += usd
    d.hours![h] = slot
    const p = (d.providers![provider] ??= emptyProvider())
    p.usd += usd
    fill(p)
    this.save()
  }

  add(model: string, usage: Usage, kind: Exclude<UsageKind, 'voice'> = 'ask'): void {
    const at = this.now()
    const t = this.totalsData
    const usd = costOf(model, usage, at)
    const hit = usage.prompt_cache_hit_tokens ?? 0
    const price = PRICES[model] ?? PRICES['deepseek-flash']
    const saved = ((hit * (price.miss - price.hit)) / 1_000_000) * (isPeak(at) ? 1 : 0.5)
    t.tokensIn += usage.prompt_tokens
    t.tokensOut += usage.completion_tokens
    t.cacheHit = (t.cacheHit ?? 0) + hit
    t.savedUsd = (t.savedUsd ?? 0) + saved
    const m = (t.byModel ??= {})[model] ?? { usd: 0, tokensIn: 0, tokensOut: 0 }
    t.byModel[model] = { usd: m.usd + usd, tokensIn: m.tokensIn + usage.prompt_tokens, tokensOut: m.tokensOut + usage.completion_tokens }
    this.book(at, kind, 'deepseek', usd, (p) => {
      p.tokensIn += usage.prompt_tokens
      p.tokensOut += usage.completion_tokens
      p.cacheHit += hit
      p.savedUsd += saved
      const pm = (p.models[model] ??= { usd: 0, tokensIn: 0, tokensOut: 0 })
      pm.usd += usd
      pm.tokensIn += usage.prompt_tokens
      pm.tokensOut += usage.completion_tokens
    })
  }

  /** Seconds of audio streamed to Deepgram (billed whether or not the words were used). */
  addVoice(seconds: number, usdPerMin = DEEPGRAM_USD_PER_MIN): void {
    if (!(seconds > 0)) return
    this.book(this.now(), 'voice', 'deepgram', (seconds / 60) * usdPerMin, (p) => {
      p.seconds += seconds
    })
  }

  private save(): void {
    try {
      writeFileSync(this.file, JSON.stringify(this.totalsData))
    } catch {
      /* usage display is best-effort */
    }
  }

  totals(): UsageTotals {
    return structuredClone(this.totalsData)
  }

  reset(): void {
    this.totalsData = emptyTotals(this.now())
    this.save()
  }
}

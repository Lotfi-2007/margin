/** What the Usage page shows. Every figure is an estimate from the providers' list prices. */
export type UsageKind = 'ask' | 'agent' | 'voice'
export type ProviderId = 'deepseek' | 'deepgram'
export type UsagePeriod = 'today' | 'yesterday' | 'week' | 'month' | 'year'

export const PROVIDERS: Record<ProviderId, { name: string; does: string }> = {
  deepseek: { name: 'DeepSeek', does: 'Answers, sketches and agents' },
  deepgram: { name: 'Deepgram', does: 'Turning your voice into text' }
}

/** Deepgram Nova-3 streaming, pay as you go, USD per minute of audio. */
export const DEEPGRAM_USD_PER_MIN = 0.0077
/** Deepgram Flux, which listens during live mode (pay as you go, December 2026). */
export const FLUX_USD_PER_MIN = { en: 0.39 / 60, multi: 0.47 / 60 }

export interface ModelUse {
  usd: number
  tokensIn: number
  tokensOut: number
}
export interface ProviderUse {
  usd: number
  tokensIn: number
  tokensOut: number
  cacheHit: number
  savedUsd: number
  /** Seconds of audio (speech-to-text providers). */
  seconds: number
  models: Record<string, ModelUse>
}
/** Cost per kind in one slot of time: [answers, agents, voice]. */
export type KindSplit = [number, number, number]

export interface UsageDay {
  /** Local date, YYYY-MM-DD. */
  day: string
  ask: number
  agent: number
  voice?: number
  /** Per hour of the day, kept for the last week only. */
  hours?: (KindSplit | 0)[]
  providers?: Partial<Record<ProviderId, ProviderUse>>
}

export interface UsageTotals {
  tokensIn: number
  tokensOut: number
  usd: number
  since: string
  cacheHit?: number
  savedUsd?: number
  byKind?: Record<'ask' | 'agent', number> & { voice?: number }
  byModel?: Record<string, ModelUse>
  /** Daily record, oldest first, up to a little over a year. */
  days?: UsageDay[]
}

export function emptyProvider(): ProviderUse {
  return { usd: 0, tokensIn: 0, tokensOut: 0, cacheHit: 0, savedUsd: 0, seconds: 0, models: {} }
}

/** Local YYYY-MM-DD for a date. */
export function localDay(at: Date): string {
  const p = (n: number): string => String(n).padStart(2, '0')
  return `${at.getFullYear()}-${p(at.getMonth() + 1)}-${p(at.getDate())}`
}

function shift(d: Date, days: number): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + days)
}

export interface UsageBar {
  key: string
  /** Shown in the tooltip. */
  label: string
  split: KindSplit
}
export interface UsageSummary {
  period: UsagePeriod
  usd: number
  /** The same length of time just before, for "up 12% on the day before". */
  prevUsd: number
  kinds: KindSplit
  providers: Partial<Record<ProviderId, ProviderUse>>
  bars: UsageBar[]
  /** Labels for the chart's two ends. */
  axis: [string, string]
}

const LENGTH: Record<Exclude<UsagePeriod, 'yesterday'>, number> = { today: 1, week: 7, month: 30, year: 365 }

function addProvider(into: ProviderUse, p: ProviderUse): void {
  into.usd += p.usd
  into.tokensIn += p.tokensIn
  into.tokensOut += p.tokensOut
  into.cacheHit += p.cacheHit
  into.savedUsd += p.savedUsd
  into.seconds += p.seconds
  for (const [m, v] of Object.entries(p.models)) {
    const cur = (into.models[m] ??= { usd: 0, tokensIn: 0, tokensOut: 0 })
    cur.usd += v.usd
    cur.tokensIn += v.tokensIn
    cur.tokensOut += v.tokensOut
  }
}

/** Days from older files carry only costs; count those as DeepSeek. */
function providersOf(d: UsageDay): Partial<Record<ProviderId, ProviderUse>> {
  if (d.providers) return d.providers
  return { deepseek: { ...emptyProvider(), usd: d.ask + d.agent } }
}

const fmtDay = (d: Date): string => d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })
const fmtHour = (h: number): string => new Date(2000, 0, 1, h).toLocaleTimeString([], { hour: 'numeric' })

/** Totals, splits and chart bars for one period ending today. */
export function summarize(days: UsageDay[] | undefined, period: UsagePeriod, now = new Date()): UsageSummary {
  const by = new Map((days ?? []).map((d) => [d.day, d]))
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const end = period === 'yesterday' ? shift(today, -1) : today
  const len = period === 'yesterday' ? 1 : LENGTH[period]
  const start = shift(end, -(len - 1))
  const dayTotal = (d?: UsageDay): number => (d ? d.ask + d.agent + (d.voice ?? 0) : 0)

  let usd = 0
  const kinds: KindSplit = [0, 0, 0]
  const providers: Partial<Record<ProviderId, ProviderUse>> = {}
  for (let i = 0; i < len; i++) {
    const d = by.get(localDay(shift(start, i)))
    if (!d) continue
    usd += dayTotal(d)
    kinds[0] += d.ask
    kinds[1] += d.agent
    kinds[2] += d.voice ?? 0
    for (const [id, p] of Object.entries(providersOf(d)) as [ProviderId, ProviderUse][]) addProvider((providers[id] ??= emptyProvider()), p)
  }
  let prevUsd = 0
  for (let i = 1; i <= len; i++) prevUsd += dayTotal(by.get(localDay(shift(start, -i))))

  const bars: UsageBar[] = []
  let axis: [string, string]
  if (len === 1) {
    // One day: hour by hour.
    const d = by.get(localDay(end))
    for (let h = 0; h < 24; h++) {
      const slot = d?.hours?.[h]
      bars.push({ key: String(h), label: `${fmtHour(h)}–${fmtHour((h + 1) % 24)}`, split: slot ? [slot[0], slot[1], slot[2]] : [0, 0, 0] })
    }
    // Older days have no hours: show the day's total as one bar at noon rather than nothing.
    if (d && !d.hours && dayTotal(d) > 0) bars[12].split = [d.ask, d.agent, d.voice ?? 0]
    axis = [fmtHour(0), period === 'today' ? 'Now' : fmtHour(23)]
  } else if (period === 'year') {
    // A year: month by month, ending with this month.
    for (let m = 11; m >= 0; m--) {
      const first = new Date(today.getFullYear(), today.getMonth() - m, 1)
      const split: KindSplit = [0, 0, 0]
      for (const d of days ?? []) {
        const [y, mo] = d.day.split('-').map(Number)
        if (y === first.getFullYear() && mo === first.getMonth() + 1) {
          split[0] += d.ask
          split[1] += d.agent
          split[2] += d.voice ?? 0
        }
      }
      bars.push({ key: localDay(first), label: first.toLocaleDateString([], { month: 'long', year: 'numeric' }), split })
    }
    axis = [new Date(today.getFullYear(), today.getMonth() - 11, 1).toLocaleDateString([], { month: 'short' }), 'This month']
  } else {
    for (let i = 0; i < len; i++) {
      const at = shift(start, i)
      const d = by.get(localDay(at))
      bars.push({ key: localDay(at), label: fmtDay(at), split: d ? [d.ask, d.agent, d.voice ?? 0] : [0, 0, 0] })
    }
    axis = [start.toLocaleDateString([], { month: 'short', day: 'numeric' }), 'Today']
  }
  return { period, usd, prevUsd, kinds, providers, bars, axis }
}

/** DeepSeek's peak hours (01-04 and 06-10 UTC on weekdays) written in the viewer's local time. */
export function peakHoursLocal(today = new Date()): string {
  const fmt = (h: number): string => {
    const d = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate(), h))
    return d.toLocaleTimeString([], { hour: 'numeric', minute: d.getMinutes() ? '2-digit' : undefined })
  }
  return `${fmt(1)}–${fmt(4)} and ${fmt(6)}–${fmt(10)}`
}

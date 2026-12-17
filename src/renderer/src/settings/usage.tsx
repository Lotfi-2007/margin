import { useEffect, useMemo, useState, type ReactElement } from 'react'
import { IPC } from '@shared/ipc'
import { peakHoursLocal, PROVIDERS, summarize, type KindSplit, type ProviderId, type UsagePeriod, type UsageTotals } from '@shared/usage'
import { Button, Segmented } from '../ui'
import './usage.css'

const MODEL_NAMES: Record<string, string> = { 'deepseek-flash': 'DeepSeek Flash', 'deepseek-v4-pro': 'DeepSeek V4 Pro' }
const PERIODS: { value: UsagePeriod; label: string; spent: string; before: string }[] = [
  { value: 'today', label: 'Today', spent: 'Spent today', before: 'yesterday' },
  { value: 'yesterday', label: 'Yesterday', spent: 'Spent yesterday', before: 'the day before' },
  { value: 'week', label: '7 days', spent: 'Spent in the last 7 days', before: 'the 7 days before' },
  { value: 'month', label: '30 days', spent: 'Spent in the last 30 days', before: 'the 30 days before' },
  { value: 'year', label: 'Year', spent: 'Spent in the last 12 months', before: 'the year before' }
]
const KINDS: { name: string; cls: string }[] = [
  { name: 'Answers and sketches', cls: 'is-ask' },
  { name: 'Agents doing tasks', cls: 'is-agent' },
  { name: 'Voice input', cls: 'is-voice' }
]

function money(n: number): string {
  if (n === 0) return '$0'
  if (n < 0.01) return '<$0.01'
  return `$${n.toFixed(n < 1000 ? 2 : 0)}`
}
function tokens(n: number): string {
  return n >= 1e6 ? `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}K` : String(n)
}
function minutes(sec: number): string {
  if (sec < 60) return `${Math.round(sec)} s`
  const m = sec / 60
  return m < 60 ? `${m.toFixed(m < 10 ? 1 : 0)} min` : `${(m / 60).toFixed(1)} h`
}
const sum = (s: KindSplit): number => s[0] + s[1] + s[2]

/** What Margin has spent, by period, provider and task. */
export function UsagePage(): ReactElement {
  const [u, setU] = useState<UsageTotals | null>(null)
  const [period, setPeriod] = useState<UsagePeriod>('month')
  const [view, setView] = useState<'providers' | 'tasks'>('providers')
  const [hover, setHover] = useState<number | null>(null)
  const [confirm, setConfirm] = useState(false)
  useEffect(() => {
    void window.margin.invoke(IPC.usageGet).then(setU)
  }, [])

  const s = useMemo(() => summarize(u?.days, period), [u, period])
  if (!u) return <div className="us-skel" />

  const p = PERIODS.find((x) => x.value === period)!
  const max = Math.max(0.0001, ...s.bars.map((b) => sum(b.split)))
  const shown = hover === null ? null : s.bars[hover]
  const change = s.prevUsd > 0 ? (s.usd - s.prevUsd) / s.prevUsd : null
  const providers = (Object.entries(s.providers) as [ProviderId, NonNullable<(typeof s.providers)[ProviderId]>][]).filter(([, v]) => v.usd > 0 || v.tokensIn > 0 || v.seconds > 0).sort((a, b) => b[1].usd - a[1].usd)
  const total = Math.max(0.0001, s.usd)

  return (
    <div className="us">
      <div className="us-periods">
        <Segmented ariaLabel="Period" value={period} onChange={(v) => (setPeriod(v), setHover(null))} options={PERIODS.map((x) => ({ value: x.value, label: x.label }))} />
      </div>

      <section className="us-hero" key={`hero-${period}`}>
        <div className="us-hero__main">
          <span className="us-hero__label">{p.spent}</span>
          <span className="us-hero__total">{money(s.usd)}</span>
        </div>
        <div className="us-hero__side">
          {change === null ? (
            <span className="us-delta is-flat">Nothing spent {p.before}</span>
          ) : (
            <span className={`us-delta ${change > 0.005 ? 'is-up' : change < -0.005 ? 'is-down' : 'is-flat'}`}>
              {Math.abs(change) < 0.005 ? 'Same as' : `${change > 0 ? '↑' : '↓'} ${Math.round(Math.abs(change) * 100)}% on`} {p.before}
            </span>
          )}
          {s.prevUsd > 0 && <span className="us-hero__prev">{money(s.prevUsd)} {p.before}</span>}
        </div>
      </section>

      <section className="us-card">
        <div className="us-card__head">
          <h3>{period === 'today' || period === 'yesterday' ? 'Hour by hour' : period === 'year' ? 'Month by month' : 'Day by day'}</h3>
          <span className="us-legend">
            {KINDS.map((k) => (
              <span key={k.cls}>
                <i className={k.cls} /> {k.name.split(' ')[0]}
              </span>
            ))}
          </span>
        </div>
        <div className="us-chart" key={`chart-${period}`} onMouseLeave={() => setHover(null)} style={{ gap: s.bars.length > 20 ? 3 : 6 }}>
          <div className="us-tip" style={{ opacity: shown ? 1 : 0, left: `${(((hover ?? 0) + 0.5) / s.bars.length) * 100}%`, top: `calc(${shown ? (1 - sum(shown.split) / max) * 100 : 0}% - 6px)` }}>
            {shown && (
              <>
                <b>{money(sum(shown.split))}</b>
                <span>{shown.label}</span>
              </>
            )}
          </div>
          {s.bars.map((b, i) => {
            const t = sum(b.split)
            return (
              <div key={b.key} className={`us-col${hover === i ? ' is-hover' : ''}${i === s.bars.length - 1 ? ' is-last' : ''}`} onMouseEnter={() => setHover(i)}>
                <div className="us-bar" style={{ height: `${(t / max) * 100}%`, animationDelay: `${i * Math.min(14, 360 / s.bars.length)}ms` }}>
                  {[2, 1, 0].map((k) =>
                    b.split[k] > 0 ? <div key={k} className={KINDS[k].cls} style={{ height: `${(b.split[k] / Math.max(t, 0.0001)) * 100}%` }} /> : null
                  )}
                </div>
              </div>
            )
          })}
        </div>
        <div className="us-axis">
          <span>{s.axis[0]}</span>
          <span>{s.axis[1]}</span>
        </div>
      </section>

      <div className="us-grid" key={`grid-${period}`}>
        <section className="us-card">
          <div className="us-card__head">
            <h3>Where it went</h3>
            <Segmented
              size="sm"
              ariaLabel="Group by"
              value={view}
              onChange={setView}
              options={[
                { value: 'providers', label: 'Providers' },
                { value: 'tasks', label: 'Tasks' }
              ]}
            />
          </div>
          {s.usd === 0 && providers.length === 0 ? (
            <p className="us-none">Nothing spent in this period.</p>
          ) : view === 'providers' ? (
            <div className="us-rows" key="providers">
              {providers.map(([id, v]) => (
                <div key={id} className="us-prov">
                  <div className="us-prov__head">
                    <span className={`us-prov__tile is-${id}`}>{PROVIDERS[id].name[0]}</span>
                    <span className="us-prov__text">
                      <b>{PROVIDERS[id].name}</b>
                      <em>{PROVIDERS[id].does}</em>
                    </span>
                    <span className="us-prov__usd">
                      <b>{money(v.usd)}</b>
                      <em>{Math.round((v.usd / total) * 100)}%</em>
                    </span>
                  </div>
                  <div className="us-meter">
                    <span className={`is-${id}`} style={{ width: `${(v.usd / total) * 100}%` }} />
                  </div>
                  {Object.entries(v.models)
                    .sort((a, b) => b[1].usd - a[1].usd)
                    .map(([m, mv]) => (
                      <div key={m} className="us-line is-sub">
                        <span>{MODEL_NAMES[m] ?? m}</span>
                        <b>{money(mv.usd)}</b>
                      </div>
                    ))}
                </div>
              ))}
            </div>
          ) : (
            <div className="us-rows" key="tasks">
              <div className="us-split__bar">
                {KINDS.map((k, i) => (
                  <span key={k.cls} className={k.cls} style={{ width: `${(s.kinds[i] / total) * 100}%` }} />
                ))}
              </div>
              {KINDS.map((k, i) => (
                <div key={k.cls} className="us-line">
                  <i className={k.cls} />
                  <span>{k.name}</span>
                  <em>{Math.round((s.kinds[i] / total) * 100)}%</em>
                  <b>{money(s.kinds[i])}</b>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="us-card">
          <div className="us-card__head">
            <h3>Tokens and audio</h3>
          </div>
          {providers.length === 0 ? (
            <p className="us-none">Nothing used in this period.</p>
          ) : (
            <div className="us-rows">
              {providers.map(([id, v]) => (
                <div key={id} className="us-prov">
                  <div className="us-prov__head">
                    <span className={`us-prov__tile is-${id}`}>{PROVIDERS[id].name[0]}</span>
                    <span className="us-prov__text">
                      <b>{PROVIDERS[id].name}</b>
                    </span>
                  </div>
                  {id === 'deepgram' ? (
                    <div className="us-line is-sub">
                      <span>Audio turned into text</span>
                      <b>{minutes(v.seconds)}</b>
                    </div>
                  ) : (
                    <>
                      <div className="us-line is-sub">
                        <span>Sent</span>
                        <b>{tokens(v.tokensIn)}</b>
                      </div>
                      <div className="us-line is-sub">
                        <span>Written back</span>
                        <b>{tokens(v.tokensOut)}</b>
                      </div>
                      <div className="us-line is-sub">
                        <span>From cache</span>
                        <b>{tokens(v.cacheHit)}</b>
                      </div>
                      {v.savedUsd > 0 && <div className="us-saved">The cache saved about {money(v.savedUsd)}.</div>}
                    </>
                  )}
                </div>
              ))}
            </div>
          )}
          <div className="us-tipbox">
            <b>Half price off-peak.</b> DeepSeek charges full price on weekdays {peakHoursLocal()} your time, and half the rest of the time.
          </div>
        </section>
      </div>

      <div className="us-foot">
        <span>An estimate from list prices, counted since {new Date(u.since).toLocaleDateString([], { month: 'long', day: 'numeric', year: 'numeric' })}. Your providers' bills are the final word.</span>
        {confirm ? (
          <span className="us-confirm">
            Start from zero?
            <Button size="sm" variant="danger" onClick={() => void window.margin.invoke('usage:reset').then((r: UsageTotals) => (setU(r), setConfirm(false)))}>
              Reset
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setConfirm(false)}>
              Keep
            </Button>
          </span>
        ) : (
          <Button size="sm" variant="ghost" onClick={() => setConfirm(true)}>
            Reset
          </Button>
        )}
      </div>
    </div>
  )
}

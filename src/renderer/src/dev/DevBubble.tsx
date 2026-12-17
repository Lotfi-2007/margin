import type { ReactElement } from 'react'
import { OFF_VIEW, type LiveView } from '@shared/livemode'
import { BubbleCard } from '../bubble/Bubble'

const t = { id: 't', text: 'Find the newest PDF in the biology folder', step: 'Opening Downloads', paused: false }
const CASES: [string, Partial<LiveView>][] = [
  ['Just started', { phase: 'listening', notice: 'Listening. Just talk.' }],
  ['Hearing', { phase: 'hearing', heard: 'hey can you circle the export button' }],
  ['Draft', { phase: 'hearing', heard: 'hey can you circle the export button', reply: "It's at the top right, next to Share.", draft: true }],
  ['Thinking', { phase: 'thinking', heard: 'what does this mean' }],
  ['Reply', { phase: 'listening', heard: 'what does this mean', reply: 'Idempotent means doing it twice gives the same result as doing it once. Like a light switch that only turns on.', final: true }],
  ['Task running', { phase: 'listening', heard: 'find my newest biology pdf', reply: 'On it.', final: true, tasks: [t] }],
  ['Two tasks, one paused', { phase: 'listening', notice: 'Paused. Tell me what to change, or say “go on”.', tasks: [{ ...t, paused: true }, { ...t, id: 'u', step: 'Searching the web for "cheap flights to Istanbul in January with one bag included"' }] }],
  ['Arabic', { phase: 'listening', heard: 'ما معنى هذا', reply: 'هذا جدول يوضح درجات الحرارة لكل شهر.', final: true }],
  ['Long', { phase: 'listening', heard: 'explain how the whole thing works from start to finish please because I really did not get any of it the first time around and I have an exam', reply: 'A heat pump moves heat instead of making it. A cold liquid picks up heat outside and turns into gas, then a compressor squeezes it until it is hot. Inside, that heat goes into the room.\n\nThen the gas cools back into a liquid and the loop starts again.', final: true }],
  ['Reconnecting', { phase: 'connecting', notice: 'Reconnecting…' }],
  ['Ended', { phase: 'off', notice: 'Live mode ended after 10 quiet minutes.' }]
]

/** Dev-only: every state of the live bubble, over a light and a dark background (#/dev-bubble). */
export function DevBubble(): ReactElement {
  return (
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', minHeight: '100vh' }}>
      {['#f4f1ea', '#23262b'].map((bg) => (
        <div key={bg} style={{ background: bg, padding: 20, display: 'flex', flexDirection: 'column', gap: 14 }}>
          {CASES.map(([name, v]) => (
            <div key={name} style={{ width: 432 }}>
              <div style={{ font: '11px sans-serif', color: '#888', marginBottom: 4 }}>{name}</div>
              <BubbleCard v={{ ...OFF_VIEW, ...v }} />
            </div>
          ))}
        </div>
      ))}
    </div>
  )
}

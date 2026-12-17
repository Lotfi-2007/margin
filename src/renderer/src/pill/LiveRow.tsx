import { useEffect, useState, type ReactElement } from 'react'
import { IPC } from '@shared/ipc'
import type { PillStatus } from '@shared/pill'

/** "Control+Alt+L" as the keys people see. */
export const keysOf = (accelerator: string): string[] => accelerator.split('+').map((k) => (k === 'Control' ? 'Ctrl' : k))

/** Live mode in the menu: start it, or mute and end it. */
export function LiveRow({ onStart }: { onStart: () => void }): ReactElement {
  const [live, setLive] = useState<PillStatus['live']>(null)
  const [shortcut, setShortcut] = useState<{ accelerator: string; ok: boolean } | null>(null)
  useEffect(() => {
    void window.margin.invoke(IPC.pillState).then((s: PillStatus) => setLive(s?.live ?? null))
    void window.margin.invoke('live:shortcut').then(setShortcut)
    return window.margin.on(IPC.pillState, (s: PillStatus) => setLive(s.live ?? null))
  }, [])
  if (live)
    return (
      <div className="mn-section mn-golive is-on">
        <span className="mn-golive__dot" aria-hidden="true" />
        <span className="mn-golive__label">{live.muted ? 'Live, microphone off' : 'Live: just talk'}</span>
        <button type="button" onClick={() => window.margin.send('live:mute', !live.muted)}>
          {live.muted ? 'Unmute' : 'Mute'}
        </button>
        <button type="button" onClick={() => window.margin.send('live:toggle')}>
          End
        </button>
      </div>
    )
  return (
    <button
      type="button"
      className="mn-section mn-golive"
      onClick={() => {
        onStart()
        window.margin.send('live:toggle')
      }}
    >
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
        <path d="M4 10v4M8 6v12M12 3v18M16 7v10M20 10v4" />
      </svg>
      <span className="mn-golive__label">Go live and just talk</span>
      {shortcut?.ok && (
        <span className="mn-golive__keys">
          {keysOf(shortcut.accelerator).map((k) => (
            <kbd key={k}>{k}</kbd>
          ))}
        </span>
      )}
    </button>
  )
}

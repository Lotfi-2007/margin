import { useEffect, useRef, useState, type ReactElement } from 'react'
import { useSettings } from '../manager/controls'
import './askbar.css'

export function AskBar(props: {
  placeholder?: string
  onSubmit: (text: string, forceAgent: boolean) => void
  focusSignal?: number
  showAgentToggle?: boolean
}): ReactElement {
  const [text, setText] = useState('')
  const [agent, setAgent] = useState(false)
  const ref = useRef<HTMLTextAreaElement>(null)
  const [settings] = useSettings()
  // The wrench only matters in Auto: with "Do it for me" on everything is done anyway, and off means never.
  const showWrench = props.showAgentToggle !== false && (settings?.agentMode ?? 'auto') === 'auto'

  useEffect(() => {
    ref.current?.focus()
  }, [props.focusSignal])

  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(120, el.scrollHeight)}px`
  }, [text])

  const submit = (): void => {
    const t = text.trim()
    if (!t) return
    props.onSubmit(t, showWrench && agent)
    setText('')
    setAgent(false)
  }

  return (
    <div className="ask">
      <textarea
        ref={ref}
        rows={1}
        value={text}
        placeholder={props.placeholder ?? 'Ask anything, or tell me what to do…'}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault()
            submit()
          }
        }}
        spellCheck
      />
      {showWrench && (
        <button
          className={`icon-btn ${agent ? 'on' : ''}`}
          title={agent ? 'Agent mode: Margin will do this for you' : 'Switch to agent mode (do it for me)'}
          aria-pressed={agent}
          onClick={() => setAgent((a) => !a)}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.8-3.8a6 6 0 0 1-7.9 7.9l-6.9 6.9a2.1 2.1 0 0 1-3-3l6.9-6.9a6 6 0 0 1 7.9-7.9z" />
          </svg>
        </button>
      )}
      <button className="icon-btn send" disabled={!text.trim()} title="Send (Enter)" onClick={submit}>
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 19V5M5 12l7-7 7 7" />
        </svg>
      </button>
    </div>
  )
}

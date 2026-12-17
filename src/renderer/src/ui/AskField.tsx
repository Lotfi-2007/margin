import { forwardRef, useRef, type KeyboardEvent, type ReactElement } from 'react'
import { Icon } from './icons'
import { IconButton } from './Button'

export interface Attachment {
  id: string
  name: string
  /** Small preview for images (object URL or data URL). */
  thumb?: string
}

export interface AskFieldProps {
  value: string
  onChange: (v: string) => void
  onSubmit: () => void
  placeholder?: string
  /** Shows the paperclip; called with the files the user picked. */
  onAttach?: (files: File[]) => void
  /** Called just before the file picker opens (the notch keeps its menu open while the picker is up). */
  onBeforePick?: () => void
  attachments?: Attachment[]
  onRemoveAttachment?: (id: string) => void
  /** Shows the agent toggle ("do it for me"). */
  agent?: { on: boolean; onToggle: () => void }
  busy?: boolean
  disabled?: boolean
  autoFocus?: boolean
  size?: 'md' | 'lg'
}

/** The question box: attach, agent mode and send. Enter sends, Shift+Enter adds a line. */
export const AskField = forwardRef<HTMLTextAreaElement, AskFieldProps>(function AskField(
  { value, onChange, onSubmit, placeholder = 'Ask anything', onAttach, onBeforePick, attachments = [], onRemoveAttachment, agent, busy, disabled, autoFocus, size = 'md' },
  ref
) {
  const picker = useRef<HTMLInputElement>(null)
  const canSend = !disabled && !busy && (value.trim().length > 0 || attachments.length > 0)

  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault()
      if (canSend) onSubmit()
    }
  }

  return (
    <div className={`m-ask m-ask--${size}${agent?.on ? ' is-agent' : ''}${disabled ? ' is-disabled' : ''}`}>
      {attachments.length > 0 && (
        <ul className="m-ask__attachments" aria-label="Attachments">
          {attachments.map((a) => (
            <li key={a.id} className="m-ask__attachment">
              {a.thumb ? <img src={a.thumb} alt="" /> : <Icon name="attach" size={14} />}
              <span className="m-ask__attachment-name">{a.name}</span>
              {onRemoveAttachment && (
                <button type="button" aria-label={`Remove ${a.name}`} onClick={() => onRemoveAttachment(a.id)}>
                  <Icon name="close" size={12} />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      <div className="m-ask__row">
        <textarea
          ref={ref}
          className="m-ask__input"
          rows={1}
          value={value}
          placeholder={agent?.on ? 'Tell Margin what to do' : placeholder}
          aria-label={agent?.on ? 'Task for Margin' : 'Question for Margin'}
          disabled={disabled}
          autoFocus={autoFocus}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={onKey}
        />
        {onAttach && (
          <>
            <IconButton icon="attach" label="Attach a file or image" disabled={disabled} onClick={() => {
              onBeforePick?.()
              picker.current?.click()
            }} />
            <input
              ref={picker}
              type="file"
              multiple
              hidden
              onChange={(e) => {
                const files = [...(e.target.files ?? [])]
                if (files.length) onAttach(files)
                e.target.value = ''
              }}
            />
          </>
        )}
        {agent && (
          <IconButton
            icon="agent"
            label={agent.on ? 'Agent mode on: Margin will do it' : 'Do it for me (agent mode)'}
            variant={agent.on ? 'filled' : 'ghost'}
            aria-pressed={agent.on}
            disabled={disabled}
            onClick={agent.onToggle}
          />
        )}
        <IconButton icon="send" label="Send" shortcut="Enter" variant="primary" disabled={!canSend} onClick={onSubmit} />
      </div>
    </div>
  )
})

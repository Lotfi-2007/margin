import { forwardRef, useEffect, useId, useLayoutEffect, useRef, useState, type InputHTMLAttributes, type KeyboardEvent, type ReactElement, type ReactNode } from 'react'
import { ACCENTS, ACCENT_NAMES, type AccentName } from '@shared/chrome'
import { Icon } from './icons'

const cx = (...c: (string | false | undefined)[]): string => c.filter(Boolean).join(' ')

/** Label + control + hint/error, stacked. */
export function Field({ label, hint, error, htmlFor, children }: { label?: ReactNode; hint?: ReactNode; error?: ReactNode; htmlFor?: string; children: ReactNode }): ReactElement {
  return (
    <div className="m-field">
      {label && (
        <label className="m-field__label" htmlFor={htmlFor}>
          {label}
        </label>
      )}
      {children}
      {error ? <p className="m-field__error">{error}</p> : hint ? <p className="m-field__hint">{hint}</p> : null}
    </div>
  )
}

export interface InputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'size'> {
  label?: ReactNode
  hint?: ReactNode
  error?: ReactNode
  mono?: boolean
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input({ label, hint, error, mono, className, id, ...rest }, ref) {
  const auto = useId()
  const inputId = id ?? auto
  const input = (
    <input
      ref={ref}
      id={inputId}
      className={cx('m-input', mono && 'm-input--mono', !!error && 'm-input--error', className)}
      aria-invalid={error ? true : undefined}
      {...rest}
    />
  )
  if (!label && !hint && !error) return input
  return (
    <Field label={label} hint={hint} error={error} htmlFor={inputId}>
      {input}
    </Field>
  )
})

export interface SelectOption<T extends string> {
  value: T
  label: string
  hint?: string
}

/** Styled single-choice dropdown (replaces native <select>). Arrow keys, Enter, Escape and type-to-close work. */
export function Select<T extends string>({
  value,
  options,
  onChange,
  label,
  ariaLabel,
  footer,
  disabled
}: {
  value: T
  options: SelectOption<T>[]
  onChange: (v: T) => void
  label?: string
  ariaLabel?: string
  footer?: ReactNode
  disabled?: boolean
}): ReactElement {
  const [open, setOpen] = useState(false)
  const [up, setUp] = useState(false)
  const [active, setActive] = useState(() => Math.max(0, options.findIndex((o) => o.value === value)))
  const root = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const listId = useId()
  const current = options.find((o) => o.value === value)

  useEffect(() => {
    if (!open) return
    // Open upward when the menu would run off the bottom of the window or scroll area.
    const r = button.current?.getBoundingClientRect()
    if (r) setUp(window.innerHeight - r.bottom < Math.min(260, 44 * options.length + 24) && r.top > window.innerHeight - r.bottom)
    const onDown = (e: MouseEvent): void => {
      if (!root.current?.contains(e.target as Node)) setOpen(false)
    }
    window.addEventListener('mousedown', onDown)
    return () => window.removeEventListener('mousedown', onDown)
  }, [open])

  const choose = (i: number): void => {
    const o = options[i]
    if (o) onChange(o.value)
    setOpen(false)
    button.current?.focus()
  }

  const onKey = (e: KeyboardEvent): void => {
    if (disabled) return
    if (!open && (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault()
      setActive(Math.max(0, options.findIndex((o) => o.value === value)))
      setOpen(true)
      return
    }
    if (!open) return
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setActive((a) => Math.min(options.length - 1, a + 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActive((a) => Math.max(0, a - 1))
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      choose(active)
    } else if (e.key === 'Escape' || e.key === 'Tab') {
      setOpen(false)
    }
  }

  return (
    <div className="m-select" ref={root}>
      {label && <span className="m-field__label">{label}</span>}
      <button
        ref={button}
        type="button"
        className="m-select__button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        aria-label={ariaLabel ?? label}
        disabled={disabled}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={onKey}
      >
        <span className="m-select__value">{current?.label ?? ''}</span>
        <Icon name="chevron-down" size={14} className="m-select__chevron" />
      </button>
      {open && (
        <div className={`m-menu m-select__menu${up ? ' is-up' : ''}`}>
          <ul role="listbox" id={listId} aria-activedescendant={`${listId}-${active}`} tabIndex={-1}>
            {options.map((o, i) => (
              <li
                key={o.value}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={o.value === value}
                className={cx('m-menu__item', i === active && 'is-active')}
                onMouseEnter={() => setActive(i)}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => choose(i)}
              >
                <span className="m-menu__text">
                  <span>{o.label}</span>
                  {o.hint && <span className="m-menu__hint">{o.hint}</span>}
                </span>
                {o.value === value && <Icon name="check" size={14} className="m-menu__check" />}
              </li>
            ))}
          </ul>
          {footer && <p className="m-menu__footer">{footer}</p>}
        </div>
      )}
    </div>
  )
}

export function Switch({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }): ReactElement {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} disabled={disabled} className={cx('m-switch', checked && 'is-on')} onClick={() => onChange(!checked)}>
      <span className="m-switch__knob" />
    </button>
  )
}

export function Checkbox({ checked, onChange, children, disabled }: { checked: boolean; onChange: (v: boolean) => void; children: ReactNode; disabled?: boolean }): ReactElement {
  return (
    <label className={cx('m-checkbox', disabled && 'is-disabled')}>
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span className="m-checkbox__box" aria-hidden="true">
        <Icon name="check" size={12} strokeWidth={3} />
      </span>
      <span>{children}</span>
    </label>
  )
}

/** A row of mutually exclusive options (2D | 3D, System | Light | Dark). The selected thumb slides between them. */
export function Segmented<T extends string>({
  value,
  options,
  onChange,
  ariaLabel,
  size = 'md'
}: {
  value: T
  options: { value: T; label: string }[]
  onChange: (v: T) => void
  ariaLabel: string
  size?: 'sm' | 'md'
}): ReactElement {
  const group = useRef<HTMLDivElement>(null)
  const [thumb, setThumb] = useState<{ x: number; w: number } | null>(null)
  const index = Math.max(0, options.findIndex((o) => o.value === value))

  useLayoutEffect(() => {
    const el = group.current?.children[index + 1] as HTMLElement | undefined
    if (!el) return
    const place = (): void => setThumb({ x: el.offsetLeft, w: el.offsetWidth })
    place()
    const ro = new ResizeObserver(place)
    ro.observe(group.current!)
    return () => ro.disconnect()
  }, [index, options.length])

  const onKey = (e: KeyboardEvent, i: number): void => {
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
    if (!step) return
    e.preventDefault()
    const n = (i + step + options.length) % options.length
    onChange(options[n].value)
    ;(group.current?.children[n + 1] as HTMLElement | undefined)?.focus()
  }
  return (
    <div ref={group} role="radiogroup" aria-label={ariaLabel} className={cx('m-segmented', `m-segmented--${size}`)}>
      <span className="m-segmented__thumb" aria-hidden="true" style={thumb ? { transform: `translateX(${thumb.x - 2}px)`, width: thumb.w } : { opacity: 0 }} />
      {options.map((o, i) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          tabIndex={o.value === value ? 0 : -1}
          className={cx('m-segmented__item', o.value === value && 'is-selected')}
          onClick={() => onChange(o.value)}
          onKeyDown={(e) => onKey(e, i)}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

/** The chrome accent presets as swatches (Settings, Appearance). */
export function AccentPicker({ value, onChange, scheme }: { value: AccentName; onChange: (v: AccentName) => void; scheme: 'light' | 'dark' }): ReactElement {
  return (
    <div role="radiogroup" aria-label="Accent color" className="m-accent-picker">
      {ACCENT_NAMES.map((name) => (
        <button
          key={name}
          type="button"
          role="radio"
          aria-checked={name === value}
          aria-label={ACCENTS[name].label}
          title={ACCENTS[name].label}
          className={cx('m-accent-picker__swatch', name === value && 'is-selected')}
          style={{ background: ACCENTS[name][scheme] }}
          onClick={() => onChange(name)}
        />
      ))}
    </div>
  )
}

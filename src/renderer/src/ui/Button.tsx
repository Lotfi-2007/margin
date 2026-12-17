import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react'
import { Icon, type IconName } from './icons'
import { Tooltip } from './feedback'

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger'
export type ButtonSize = 'sm' | 'md' | 'lg'

type Native = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'>

export interface ButtonProps extends Native {
  variant?: ButtonVariant
  size?: ButtonSize
  icon?: IconName
  children?: ReactNode
}

const cx = (...c: (string | false | undefined)[]): string => c.filter(Boolean).join(' ')

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'secondary', size = 'md', icon, className, children, type = 'button', ...rest },
  ref
) {
  return (
    <button ref={ref} type={type} className={cx('m-btn', `m-btn--${variant}`, `m-btn--${size}`, className)} {...rest}>
      {icon && <Icon name={icon} size={size === 'lg' ? 18 : 16} />}
      {children}
    </button>
  )
})

export interface IconButtonProps extends Native {
  icon: IconName
  /** Accessible name, also shown as the tooltip. */
  label: string
  /** Keyboard shortcut shown in the tooltip. */
  shortcut?: string
  variant?: 'ghost' | 'filled' | 'primary'
  size?: ButtonSize
  /** Hide the tooltip (e.g. inside dense title bars where the label is obvious). */
  noTooltip?: boolean
}

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { icon, label, shortcut, variant = 'ghost', size = 'md', noTooltip, className, type = 'button', ...rest },
  ref
) {
  const btn = (
    <button ref={ref} type={type} aria-label={label} className={cx('m-icon-btn', `m-icon-btn--${variant}`, `m-icon-btn--${size}`, className)} {...rest}>
      <Icon name={icon} size={size === 'lg' ? 20 : 16} />
    </button>
  )
  return noTooltip ? btn : <Tooltip label={label} shortcut={shortcut}>{btn}</Tooltip>
})

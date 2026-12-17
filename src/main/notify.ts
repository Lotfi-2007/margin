import { Notification } from 'electron'
import { appIconPath } from './appIcon'

export interface NotifyOptions {
  title: string
  body: string
  onClick?: () => void
  /** Buttons on the toast, in order. */
  actions?: { text: string; run?: () => void }[]
}

/** One way to show a Windows notification, always from "Margin" and with Margin's current icon. */
export function notify(o: NotifyOptions): void {
  if (!Notification.isSupported()) return
  const n = new Notification({
    title: o.title,
    body: o.body,
    icon: appIconPath(),
    actions: o.actions?.map((a) => ({ type: 'button' as const, text: a.text }))
  })
  if (o.onClick) n.on('click', o.onClick)
  n.on('action', (_e, index) => o.actions?.[index]?.run?.())
  n.show()
}

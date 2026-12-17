import type { ReactElement } from 'react'
import { DevSketch } from './dev/DevSketch'
import { DevNotch } from './dev/DevNotch'
import { DevPanel } from './dev/DevPanel'
import { DevExplainers } from './dev/DevExplainers'
import { DevUI } from './dev/DevUI'
import { DevOverlay } from './dev/DevOverlay'
import { DevBubble } from './dev/DevBubble'
import { Bubble } from './bubble/Bubble'
import { Manager } from './manager/Manager'
import { Pill } from './pill/Pill'
import { Panel } from './panel/Panel'
import { Overlay } from './overlay/Overlay'
import { useChrome } from './ui'

export function parseRoute(hash: string): { path: string; params: URLSearchParams } {
  const raw = hash.replace(/^#/, '') || '/pill'
  const [path, query = ''] = raw.split('?')
  return { path, params: new URLSearchParams(query) }
}

export function Router(): ReactElement {
  useChrome()
  const { path, params } = parseRoute(window.location.hash)
  switch (path) {
    case '/pill':
      return <Pill />
    case '/panel':
      return <Panel id={params.get('id') ?? ''} role={params.get('role') === 'sketch' ? 'sketch' : 'notes'} />
    case '/bubble':
      return <Bubble />
    case '/dev-bubble':
      return <DevBubble />
    case '/overlay':
      return <Overlay />
    case '/manager':
      return <Manager initialTab={params.get('tab') ?? 'settings'} />
    case '/dev-explainers':
      return <DevExplainers />
    case '/dev-panel':
      return <DevPanel />
    case '/dev-notch':
      return <DevNotch />
    case '/dev-ui':
      return <DevUI />
    case '/dev-overlay':
      return <DevOverlay />
    case '/dev-sketch':
      return <DevSketch />
    default:
      return <div>Unknown route {path}</div>
  }
}

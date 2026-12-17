import { useEffect, type ReactElement } from 'react'
import type { MarkOp } from '@shared/scene/types'
import { Overlay } from '../overlay/Overlay'
import { emit } from './DevNotch'

/** A pretend app under the overlay, so marks can be checked on a realistic screen. */
function FakeApp(): ReactElement {
  const row = (t: string, d: string, on: boolean, id?: string): ReactElement => (
    <div id={id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '14px 0', borderBottom: '1px solid #ececef' }}>
      <div>
        <div style={{ fontSize: 14, fontWeight: 600 }}>{t}</div>
        <div style={{ fontSize: 13, color: '#6b6b76', marginTop: 3 }}>{d}</div>
      </div>
      <div style={{ width: 40, height: 22, borderRadius: 11, background: on ? '#2563eb' : '#d4d4d8', position: 'relative' }}>
        <div style={{ position: 'absolute', top: 2, left: on ? 20 : 2, width: 18, height: 18, borderRadius: 9, background: '#fff' }} />
      </div>
    </div>
  )
  return (
    <div style={{ position: 'fixed', inset: 0, background: 'linear-gradient(135deg, #3b4f6b, #1f2a3a)', fontFamily: 'Segoe UI, Inter, sans-serif', color: '#18181b' }}>
      <div style={{ position: 'absolute', left: 120, top: 70, width: 1040, height: 660, background: '#fff', borderRadius: 10, boxShadow: '0 20px 60px rgba(0,0,0,.4)', display: 'flex', overflow: 'hidden' }}>
        <div style={{ width: 220, background: '#f4f4f6', padding: '24px 14px', display: 'flex', flexDirection: 'column', gap: 4, fontSize: 14 }}>
          {['General', 'Accounts', 'Backup', 'Sharing', 'Storage', 'Privacy'].map((n) => (
            <div key={n} id={`nav-${n}`} style={{ padding: '8px 12px', borderRadius: 6, background: n === 'Backup' ? '#e4e4ea' : undefined, fontWeight: n === 'Backup' ? 600 : 400 }}>{n}</div>
          ))}
        </div>
        <div style={{ flex: 1, padding: '28px 40px' }}>
          <h1 id="title" style={{ margin: 0, fontSize: 24, fontWeight: 600 }}>Backup & sync</h1>
          <p style={{ margin: '8px 0 18px', color: '#6b6b76', fontSize: 14 }}>Keep a copy of your photos in the cloud.</p>
          {row('Back up photos', 'Uploads new photos when you are on Wi-Fi', true)}
          {row('Use mobile data', 'May use a lot of data', false, 'mobile')}
          {row('Original quality', 'Takes more storage space', false)}
          {row('Back up videos', 'Videos over 10 min are skipped', true)}
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 28 }}>
            <button style={{ padding: '9px 18px', borderRadius: 6, border: '1px solid #d4d4d8', background: '#fff', fontSize: 14 }}>Cancel</button>
            <button id="save" style={{ padding: '9px 22px', borderRadius: 6, border: 'none', background: '#2563eb', color: '#fff', fontSize: 14, fontWeight: 600 }}>Save</button>
          </div>
        </div>
      </div>
    </div>
  )
}

function markOn(id: string, kind: MarkOp['kind'], text?: string, pad = 0): MarkOp {
  const r = document.getElementById(id)!.getBoundingClientRect()
  const W = window.innerWidth, H = window.innerHeight
  return { op: 'mark', kind, text, x: ((r.left - pad) / W) * 1000, y: ((r.top - pad) / H) * 1000, w: ((r.width + pad * 2) / W) * 1000, h: ((r.height + pad * 2) / H) * 1000 }
}

/** Plays a scripted answer: the buddy follows a pretend mouse, then draws one of each mark. `?clear=ms` clears. */
export function DevOverlay(): ReactElement {
  useEffect(() => {
    const q = new URLSearchParams(window.location.hash.split('?')[1] ?? '')
    const t: ReturnType<typeof setTimeout>[] = []
    const at = (ms: number, fn: () => void): void => void t.push(setTimeout(fn, ms))
    at(100, () => emit('buddy:pos', { visible: true, x: 980, y: 640, color: '#e8952b', mode: 'follow' }))
    at(300, () => emit('overlay:mark', { mark: markOn('save', 'circle', 'then Save', 4) }))
    at(1300, () => emit('overlay:mark', { mark: markOn('mobile', 'box', 'turn this on', 2) }))
    at(2300, () => emit('overlay:mark', { mark: markOn('title', 'underline') }))
    at(2900, () => emit('overlay:mark', { mark: markOn('nav-Storage', 'arrow', 'more space here') }))
    at(3600, () => emit('overlay:mark', { mark: { op: 'mark', kind: 'badge', x: 222, y: 172, w: 10, h: 10 } }))
    at(3800, () => emit('overlay:mark', { mark: { op: 'mark', kind: 'badge', x: 222, y: 218, w: 10, h: 10 } }))
    at(4300, () => emit('overlay:mark', { mark: { op: 'mark', kind: 'note', text: 'Wi-Fi only keeps your data plan safe', x: 640, y: 740, w: 160, h: 40 } }))
    const clear = Number(q.get('clear'))
    if (clear) at(clear, () => emit('overlay:clear', {}))
    if (q.get('ink')) at(200, () => emit('ink:start', {}))
    return () => t.forEach(clearTimeout)
  }, [])
  return (
    <>
      <FakeApp />
      <Overlay />
    </>
  )
}

import { useEffect, useMemo, useState, type ReactElement } from 'react'
import type { SceneOp } from '@shared/scene/types'
import { SceneLineStream } from '@shared/scene/stream'
import { useTheme } from '../theme/useTheme'
import { Scene2D } from '../sketch/Scene2D'
import { Scene3D } from '../sketch/Scene3D'
import { CAR_EXAMPLE, FIGURE_EXAMPLE } from '@shared/scene/grammar'

export const DEMO_2D = `title "Energy to motion"
mode 2d
node bat "Battery" 18 14 shape=box
icon battery 6 14 size=7
node ctl "Controller" 18 34 shape=box
node mot "Motor" 18 54 shape=circle w=13
node whl "Wheels" 60 54 shape=pill w=22
arrow bat ctl "DC power"
arrow ctl mot "AC"
arrow mot whl "torque"
arrow whl bat "braking → recharge" dashed curve=-0.4
text "regen sends energy back" 66 30 size=4 color=accent
chip "Show braking in 2D"
chip "How the motor turns"`

export const DEMO_3D = `title "Delivery cart"
mode 3d
part deck box 5 0.35 2.4 0 0 0 color=gray
part cargo box 2 1.6 2 -1.3 1 0
part pack box 1.4 0.2 1 0.4 0.3 0 color=accent
part motor cylinder 0.9 0.5 0.9 1.4 0.4 0 rot=1.5708,0,0
part w1 cylinder 0.9 0.35 0.9 -1.8 -0.35 1.3 rot=1.5708,0,0 color=ink
part w2 cylinder 0.9 0.35 0.9 1.8 -0.35 1.3 rot=1.5708,0,0 color=ink
part w3 cylinder 0.9 0.35 0.9 -1.8 -0.35 -1.3 rot=1.5708,0,0 color=ink
part w4 cylinder 0.9 0.35 0.9 1.8 -0.35 -1.3 rot=1.5708,0,0 color=ink
part hitch torus 0.5 0.12 0.5 2.7 0.05 0 rot=0,1.5708,0
label pack "Battery" side=left
label cargo "Cargo box" side=left
label motor "Drive motor" side=right
label hitch "Trailer hitch" side=right
anim w1 spin axis=y speed=1
anim w2 spin axis=y speed=1
chip "How regen braking works"
chip "Show the motor in 2D"`

/** The overlapping diagram from the owner's v0.2 report, to check the layout pass. */
export const DEMO_MESSY = `title "Running Kokoro locally"
mode 2d
node k "kokoro-82M" 20 20 color=accent
node gpu "GPU\\noptional" 50 20 color=gray
node cpu "CPU fine" 80 20 color=gray
icon bolt 80 20 size=6
node py "Python 3.9+" 20 40 color=blue
node pip "pip install kokoro" 50 40 color=blue
node vf "Voice files\\n(~few MB)" 80 40 color=gray
node scr "python script\\nor HF Space" 20 60 color=green
node wav "WAV audio out" 50 60 color=green
node ram "~1-2 GB RAM" 80 60 color=gray
arrow k cpu "runs here"
arrow k gpu "optional"
arrow k scr
arrow py pip
arrow pip scr
arrow vf scr
arrow cpu ram
arrow scr wav
text "Apache-2.0: free, even commercial" 45 72
text "82M params — tiny, no big GPU needed" 50 72
curve 88 60 100 40 88 20 arrow dashed color=accent
group g1 "Inputs" 8 32 54 18
node db "Model cache" 110 40 shape=cylinder
node user "You" -10 40 shape=person
arrow user py route=elbow
arrow cpu db route=curve "loads"`

/** The owner's v0.4 report: star text overflow, doubled dashes, an arrow through a box. */
export const DEMO_BRAZIL = `title "Brazil vs Trump"
mode 2d
node trump "Trump" 10 12 shape=person color=red
node tariffs "50% Tariffs on Brazil" 40 12 shape=hexagon color=yellow
node bolso "Free Bolsonaro (from prison)" 40 34 shape=document
node brazil "Brazil (Lula)" 45 55 color=green
node trade "Diversify trade: China + BRICS" 12 58 shape=cloud color=blue
node hold "Brazil holds Trump backs off" 78 16 shape=star color=green
node back "Tariff back-&-forth" 78 58 shape=diamond color=yellow
arrow trump tariffs "pressure" color=red
arrow trump bolso "aim" route=elbow color=red
arrow tariffs brazil route=curve color=red
arrow brazil trade color=green
arrow brazil back "respond" color=green
arrow back hold "result" color=green
arrow trade hold "to force" dashed color=blue
line 10 72 70 72 dashed
text "Time →" 4 72 size=4`

export const DEMO_CAR2D = `title "A car"
mode 2d
poly "10,40 20,30 34,22 58,22 70,30 88,32 92,40 92,46 10,46" color=ink fill=red
poly "36,25 56,25 64,31 30,31" fill=#bfe3f2
circle 28 46 7 fill=#333
circle 28 46 3 fill=#ccc
circle 74 46 7 fill=#333
circle 74 46 3 fill=#ccc
rect 88 35 4 3 fill=yellow
text "headlight" 98 30 size=3.5
text "wheel" 28 58 size=3.5`

/** Streams a canned scene line by line so the renderer can be checked without an API key. */
export function useDemoStream(source: string, intervalMs = 80): SceneOp[] {
  const [ops, setOps] = useState<SceneOp[]>([])
  useEffect(() => {
    setOps([])
    const stream = new SceneLineStream()
    const lines = source.split('\n')
    let i = 0
    const t = setInterval(() => {
      if (i >= lines.length) {
        clearInterval(t)
        return
      }
      const got = stream.push(lines[i++] + '\n')
      if (got.length) setOps((prev) => [...prev, ...got])
    }, intervalMs)
    return () => clearInterval(t)
  }, [source, intervalMs])
  return ops
}

export function DevSketch(): ReactElement {
  const theme = useTheme()
  const params = new URLSearchParams(window.location.hash.split('?')[1] ?? '')
  const which = params.get('scene')
  // ?src=<base64 of any scene text> renders a scene from outside (model output under test); w/h size the stage.
  const custom = params.get('src') ? new TextDecoder().decode(Uint8Array.from(atob(params.get('src')!.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))) : null
  const is3d = custom ? /^\s*(part|shape|lathe|pipe)\s/m.test(custom) : which === '3d' || which === 'car' || which === 'figure'
  const ops = useDemoStream(custom ?? (which === 'figure' ? `title "Dial indicator"\nmode 3d\n${FIGURE_EXAMPLE}` : which === 'car' ? `title "Car"\nmode 3d\n${CAR_EXAMPLE}` : is3d ? DEMO_3D : which === 'messy' ? DEMO_MESSY : which === 'brazil' ? DEMO_BRAZIL : which === 'car2d' ? DEMO_CAR2D : DEMO_2D), Number(params.get('ms') ?? (which === 'messy' || which === 'brazil' ? 20 : 80)))
  // ?apart=1 and ?t=0.6 show the figure taken apart / with its control held at a value.
  const apartQ = params.get('apart'), tQ = params.get('t'), tweaksQ = params.get('tweaks'), isoQ = params.get('isolate')
  const preset = useMemo(() => ({ apart: apartQ === '1', t: tQ === null ? undefined : Number(tQ), tweaks: tweaksQ === '1', isolate: isoQ ?? undefined }), [apartQ, tQ, tweaksQ, isoQ])
  const stageW = Number(params.get('w') ?? 460)
  const stageH = Number(params.get('h') ?? 380)
  return (
    <div style={{ padding: 24, minHeight: '100%', background: `${theme.paperPattern === 'none' ? '' : theme.paperPattern + ','} ${theme.paper}`, overflow: 'hidden' }}>
      <div style={{ width: which === 'messy' || which === 'brazil' ? 820 : stageW, height: which === 'messy' || which === 'brazil' ? 560 : undefined }}>
        {is3d ? (
          <div style={{ height: stageH }}>
            <Scene3D ops={ops} theme={theme} preset={preset} />
          </div>
        ) : (
          <Scene2D ops={ops} theme={theme} fill={which === 'messy' || which === 'brazil'} />
        )}
      </div>
    </div>
  )
}

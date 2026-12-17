import { SceneLineStream } from '@shared/scene/stream'
import { useEffect, type ReactElement } from 'react'
import { Panel } from '../panel/Panel'
import { emit } from './DevNotch'

// A full drivetrain, written in the scene language the way the model would.
const SCENE_TEXT = `title "Bike drivetrain"
mode 2d
node ped "Pedals" 10 38 shape=circle w=11
node ring "Chainring" 34 38 shape=circle w=17
node cog "Rear cog" 70 38 shape=circle w=11
node wheel "Rear wheel" 92 38 shape=circle w=15
node der "Derailleur" 70 66 shape=box
arrow ped ring "you push"
arrow ring cog "chain pulls"
arrow cog wheel "spins"
arrow der cog "moves the chain" dashed color=accent
icon bike 52 12 size=8
text "big ring + small cog = fast, but harder to push" 50 84 size=4 color=accent`
const SCENE = new SceneLineStream().push(SCENE_TEXT + '\n')

/** Dev-only: one answer pair fed with a scripted conversation (#/dev-panel?role=notes|sketch&state=answer|thinking|error). */
export function DevPanel(): ReactElement {
  const params = new URLSearchParams(window.location.hash.split('?')[1] ?? '')
  const role = params.get('role') === 'sketch' ? 'sketch' : 'notes'
  const state = params.get('state') ?? 'answer'
  useEffect(() => {
    const id = 'dev'
    const t = setTimeout(() => {
      emit('panel:init', { id, conversationId: 'c1', question: 'how does a bike’s gearing actually work?' })
      emit('panel:show', { id })
      if (state === 'thinking') return
      if (state === 'error') return emit('panel:error', { id, message: 'DeepSeek did not answer: the connection timed out after 30 seconds.' })
      for (const op of SCENE) emit('panel:op', { id, op })
      emit('panel:text', { id, delta: 'Your pedals turn the **chainring**, and the chain carries that turn back to a **cog** on the rear wheel.\n\nA big chainring with a small cog spins the wheel several times per pedal stroke: fast, but harder to push.' })
      emit('panel:done', { id })
      emit('panel:turn', { id, question: 'so what does the derailleur do?' })
      emit('panel:text', { id, delta: 'It nudges the chain sideways onto a different cog, so you can change how hard you push without stopping' })
      emit('panel:chips', { id, chips: ['Animate the chain moving', 'Show gear shifting', 'Show it in 3D'] })
      for (const op of SCENE) emit('panel:op', { id, op })
    }, 50)
    return () => clearTimeout(t)
  }, [state])
  return <Panel id="dev" role={role} />
}

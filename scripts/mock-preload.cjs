// Dev-only stand-in for the real preload so renderer routes can be snapshotted without the main process.
const { contextBridge } = require('electron')

const settings = {
  theme: process.env.MOCK_THEME || 'sketchbook',
  drawModel: 'deepseek-flash',
  agentModel: 'deepseek-flash',
  agentEffort: 'low',
  approval: 'balanced',
  maxAgents: 3,
  micDeviceId: null,
  language: 'en',
  startWithWindows: false,
  onboarded: true,
  agentMode: 'auto',
  inkWhileTalking: true,
  idleAnimations: true,
  buddyCursor: { enabled: true, color: '#e8952b' },
  voice: { speak: true, voiceId: 'F1', speed: 1.05, showNotes: true },
  hotkeys: { ask: 'Control+Alt+X' }
}

const fixtures = JSON.parse(process.env.MOCK_FIXTURES || '{}')
// MOCK_EVENTS: {"channel": payload} delivered to the first listener of each channel.
const events = JSON.parse(process.env.MOCK_EVENTS || '{}')

contextBridge.exposeInMainWorld('margin', {
  invoke: async (channel) => {
    if (channel in fixtures) return fixtures[channel]
    if (channel === 'settings:get') return settings
    if (channel === 'keys:status') return { deepseek: true, deepgram: false }
    return null
  },
  send: () => {},
  on: (channel, cb) => {
    if (channel in events) setTimeout(() => cb(events[channel]), 300)
    return () => {}
  }
})

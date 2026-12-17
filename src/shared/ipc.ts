// IPC channel names shared by main, preload and renderer.
export const IPC = {
  // settings & keys
  settingsGet: 'settings:get',
  settingsUpdate: 'settings:update',
  settingsChanged: 'settings:changed',
  keysSet: 'keys:set',
  keysStatus: 'keys:status',
  keysTest: 'keys:test',
  usageGet: 'usage:get',
  // pill
  pillState: 'pill:state',
  pillExpand: 'pill:expand',
  pillTranscript: 'pill:transcript',
  pillFocusAsk: 'pill:focus-ask',
  // asking
  ask: 'ask:submit',
  // panels
  panelInit: 'panel:init',
  panelOp: 'panel:op',
  panelText: 'panel:text',
  panelChips: 'panel:chips',
  panelError: 'panel:error',
  panelDone: 'panel:done',
  panelClose: 'panel:close',
  panelPin: 'panel:pin',
  panelReady: 'panel:ready',
  // overlay
  overlayMark: 'overlay:mark',
  overlayClear: 'overlay:clear',
  // voice
  voiceStart: 'voice:start',
  voiceStop: 'voice:stop',
  voiceChunk: 'voice:chunk',
  // agents
  agentsUpdate: 'agents:update',
  agentsCancel: 'agents:cancel',
  approvalRequest: 'approval:request',
  approvalAnswer: 'approval:answer',
  waitRequest: 'wait:request',
  waitAnswer: 'wait:answer',
  // skills
  skillsList: 'skills:list',
  skillsGet: 'skills:get',
  skillsInspectZip: 'skills:inspect-zip',
  skillsInstall: 'skills:install',
  skillsExport: 'skills:export',
  skillsToggle: 'skills:toggle',
  skillsRemove: 'skills:remove',
  skillsCreate: 'skills:create',
  // history
  historyList: 'history:list',
  historyOpen: 'history:open',
  historyClear: 'history:clear',
  // manager
  managerOpen: 'manager:open',
  // window chrome (minimize / maximize / close, and the maximized state for the restore icon)
  winControl: 'win:control',
  winWatch: 'win:watch',
  winState: 'win:state'
} as const

export type Rect = { x: number; y: number; width: number; height: number }

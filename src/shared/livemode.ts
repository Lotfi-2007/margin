/** Live mode: what the bubble and the notch show. */
export type LivePhase = 'off' | 'connecting' | 'listening' | 'hearing' | 'thinking' | 'replying'

export interface LiveTask {
  id: string
  text: string
  /** The latest step, in plain words. */
  step: string
  paused: boolean
}

export interface LiveView {
  phase: LivePhase
  muted: boolean
  /** What the user is saying, as it is recognized. */
  heard: string
  reply: string
  /** The reply may still change: the user might not be done talking. */
  draft: boolean
  /** The reply is complete. */
  final: boolean
  tasks: LiveTask[]
  notice: string | null
}

export const OFF_VIEW: LiveView = { phase: 'off', muted: false, heard: '', reply: '', draft: false, final: false, tasks: [], notice: null }

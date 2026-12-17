export type PillState =
  | 'idle'
  | 'listening'
  | 'thinking'
  | 'drawing'
  | 'working'
  | 'needs-approval'
  | 'done'
  | 'error'
  | 'speaking'

export interface PillStatus {
  state: PillState
  text?: string
  /** Number of agents currently running. */
  agents?: number
  /** Live mode is on: the microphone is open (unless muted). */
  live?: { muted: boolean } | null
}

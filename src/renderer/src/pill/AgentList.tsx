/** An agent as the pill shows it (from the agents:update broadcast). */
export interface AgentStepView {
  kind: string
  text: string
}

export interface AgentView {
  id: string
  text: string
  status: 'queued' | 'running' | 'done' | 'failed' | 'cancelled'
  steps: AgentStepView[]
  summary: string
}

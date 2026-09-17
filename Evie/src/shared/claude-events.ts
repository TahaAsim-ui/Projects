export interface ActivityStartEvent {
  type: 'activity_start'
  id: string
  toolName: string
  input: unknown
}

export interface ActivityEndEvent {
  type: 'activity_end'
  id: string
  isError: boolean
}

export interface TextDeltaEvent {
  type: 'text_delta'
  text: string
}

export interface DoneEvent {
  type: 'done'
  text: string
}

export interface ErrorEvent {
  type: 'error'
  message: string
}

export interface CancelledEvent {
  type: 'cancelled'
}

export type ClaudeEvent =
  | ActivityStartEvent
  | ActivityEndEvent
  | TextDeltaEvent
  | DoneEvent
  | ErrorEvent
  | CancelledEvent

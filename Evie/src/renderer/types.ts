export interface ChatMessage {
  role: 'user' | 'assistant' | 'error'
  content: string
}

export interface ActivityEntry {
  id: string
  toolName: string
  input: unknown
  status: 'running' | 'success' | 'error'
}

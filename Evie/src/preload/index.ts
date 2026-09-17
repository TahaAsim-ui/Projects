import { contextBridge, ipcRenderer } from 'electron'
import type { ClaudeEvent } from '../shared/claude-events'
import type { VoiceState } from '../shared/voice-state'

const api = {
  askClaude: (prompt: string): void => ipcRenderer.send('ask-claude', prompt),
  onClaudeEvent: (callback: (event: ClaudeEvent) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, payload: ClaudeEvent): void => callback(payload)
    ipcRenderer.on('claude-event', listener)
    return () => ipcRenderer.removeListener('claude-event', listener)
  },
  resetConversation: (): Promise<void> => ipcRenderer.invoke('reset-conversation'),
  getSystemStatus: (): Promise<{ hostname: string; platform: string; memUsedPct: number }> =>
    ipcRenderer.invoke('get-system-status'),
  minimizeWindow: (): void => ipcRenderer.send('window-minimize'),
  closeWindow: (): void => ipcRenderer.send('window-close'),

  onVoiceState: (callback: (state: VoiceState) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, state: VoiceState): void => callback(state)
    ipcRenderer.on('voice-state', listener)
    return () => ipcRenderer.removeListener('voice-state', listener)
  },
  onVoiceTranscript: (callback: (text: string) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, text: string): void => callback(text)
    ipcRenderer.on('voice-transcript', listener)
    return () => ipcRenderer.removeListener('voice-transcript', listener)
  },
  onSpeakAudio: (callback: (dataUrl: string) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, dataUrl: string): void => callback(dataUrl)
    ipcRenderer.on('speak-audio', listener)
    return () => ipcRenderer.removeListener('speak-audio', listener)
  },
  notifyPlaybackEnded: (): void => ipcRenderer.send('voice-playback-ended'),
  triggerVoiceManually: (): void => ipcRenderer.send('voice-manual-trigger'),
  cancelCurrentTurn: (): void => ipcRenderer.send('cancel-current-turn'),
  onVoiceInterrupt: (callback: () => void): (() => void) => {
    const listener = (): void => callback()
    ipcRenderer.on('voice-interrupt', listener)
    return () => ipcRenderer.removeListener('voice-interrupt', listener)
  }
}

contextBridge.exposeInMainWorld('api', api)

export type Api = typeof api

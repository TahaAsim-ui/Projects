import { useEffect, useRef, useState } from 'react'
import { AnimatePresence } from 'framer-motion'
import TitleBar from './components/TitleBar'
import StatusOrb from './components/StatusOrb'
import TranscriptPanel from './components/TranscriptPanel'
import InputBar from './components/InputBar'
import Sidebar from './components/Sidebar'
import type { ChatMessage, ActivityEntry } from './types'
import type { ClaudeEvent } from '../shared/claude-events'
import type { VoiceState } from '../shared/voice-state'

declare global {
  interface Window {
    api: {
      askClaude: (prompt: string) => void
      onClaudeEvent: (callback: (event: ClaudeEvent) => void) => () => void
      resetConversation: () => Promise<void>
      getSystemStatus: () => Promise<{ hostname: string; platform: string; memUsedPct: number }>
      minimizeWindow: () => void
      closeWindow: () => void
      onVoiceState: (callback: (state: VoiceState) => void) => () => void
      onVoiceTranscript: (callback: (text: string) => void) => () => void
      onSpeakAudio: (callback: (dataUrl: string) => void) => () => void
      notifyPlaybackEnded: () => void
      triggerVoiceManually: () => void
      cancelCurrentTurn: () => void
      onVoiceInterrupt: (callback: () => void) => () => void
    }
  }
}

const MAX_ACTIVITY_ENTRIES = 40

export default function App(): JSX.Element {
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [activity, setActivity] = useState<ActivityEntry[]>([])
  const [voiceState, setVoiceState] = useState<VoiceState>('idle')
  const [streamingText, setStreamingText] = useState('')
  const [transcriptOpen, setTranscriptOpen] = useState(true)
  const audioRef = useRef<HTMLAudioElement>(null)

  useEffect(() => {
    const unsubClaude = window.api.onClaudeEvent((event) => {
      if (event.type === 'text_delta') {
        setStreamingText((prev) => prev + event.text)
      } else if (event.type === 'activity_start') {
        setActivity((prev) => [
          ...prev.slice(-(MAX_ACTIVITY_ENTRIES - 1)),
          { id: event.id, toolName: event.toolName, input: event.input, status: 'running' }
        ])
      } else if (event.type === 'activity_end') {
        setActivity((prev) =>
          prev.map((entry) =>
            entry.id === event.id ? { ...entry, status: event.isError ? 'error' : 'success' } : entry
          )
        )
      } else if (event.type === 'done') {
        setMessages((prev) => [...prev, { role: 'assistant', content: event.text }])
        setStreamingText('')
      } else if (event.type === 'error') {
        setMessages((prev) => [...prev, { role: 'error', content: event.message }])
        setStreamingText('')
      } else if (event.type === 'cancelled') {
        setStreamingText('')
      }
    })

    const unsubVoiceState = window.api.onVoiceState(setVoiceState)

    const unsubTranscript = window.api.onVoiceTranscript((text) => {
      setMessages((prev) => [...prev, { role: 'user', content: text }])
    })

    const unsubSpeak = window.api.onSpeakAudio((dataUrl) => {
      if (audioRef.current) {
        audioRef.current.src = dataUrl
        audioRef.current.play().catch(() => {})
      }
    })

    const unsubInterrupt = window.api.onVoiceInterrupt(() => {
      if (audioRef.current) {
        audioRef.current.pause()
        audioRef.current.currentTime = 0
      }
      window.api.notifyPlaybackEnded()
    })

    return () => {
      unsubClaude()
      unsubVoiceState()
      unsubTranscript()
      unsubSpeak()
      unsubInterrupt()
    }
  }, [])

  function handleSubmit(text: string): void {
    setMessages((prev) => [...prev, { role: 'user', content: text }])
    setStreamingText('')
    window.api.askClaude(text)
  }

  async function handleReset(): Promise<void> {
    await window.api.resetConversation()
    setMessages([])
    setActivity([])
    setStreamingText('')
  }

  // The orb does double duty: click it while idle to talk without the wake
  // word, or click it while Jarvis is thinking/speaking to cut it off —
  // same gesture as the "wait" word or the global hotkey.
  function handleOrbClick(): void {
    if (voiceState === 'idle') {
      window.api.triggerVoiceManually()
    } else if (voiceState === 'thinking' || voiceState === 'speaking') {
      window.api.cancelCurrentTurn()
    }
  }

  return (
    <div className="app-shell">
      <TitleBar
        voiceState={voiceState}
        transcriptOpen={transcriptOpen}
        onToggleTranscript={() => setTranscriptOpen((v) => !v)}
        onReset={handleReset}
      />
      <div className="app-body">
        <div className="app-main">
          <StatusOrb voiceState={voiceState} onManualTrigger={handleOrbClick} />
          <AnimatePresence>
            {transcriptOpen && (
              <TranscriptPanel
                messages={messages}
                streamingText={streamingText}
                onClose={() => setTranscriptOpen(false)}
              />
            )}
          </AnimatePresence>
        </div>
        <Sidebar activity={activity} />
      </div>
      <InputBar disabled={voiceState !== 'idle'} onSubmit={handleSubmit} />
      <audio ref={audioRef} onEnded={() => window.api.notifyPlaybackEnded()} style={{ display: 'none' }} />
    </div>
  )
}

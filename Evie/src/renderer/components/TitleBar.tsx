import type { VoiceState } from '../../shared/voice-state'

interface Props {
  voiceState: VoiceState
  transcriptOpen: boolean
  onToggleTranscript: () => void
  onReset: () => void
}

export default function TitleBar({ voiceState, transcriptOpen, onToggleTranscript, onReset }: Props): JSX.Element {
  return (
    <div className="title-bar">
      <div className="title-bar__brand">
        <span className={`status-dot${voiceState !== 'idle' ? ' status-dot--thinking' : ''}`} />
        Jarvis
      </div>
      <div className="title-bar__controls">
        <button
          className={`hud-btn${transcriptOpen ? ' hud-btn--active' : ''}`}
          title="Toggle transcript"
          onClick={onToggleTranscript}
        >
          ☰
        </button>
        <button className="hud-btn" title="New conversation" onClick={onReset}>
          ↺
        </button>
        <button className="hud-btn" title="Minimize" onClick={() => window.api.minimizeWindow()}>
          −
        </button>
        <button className="hud-btn hud-btn--close" title="Close" onClick={() => window.api.closeWindow()}>
          ×
        </button>
      </div>
    </div>
  )
}

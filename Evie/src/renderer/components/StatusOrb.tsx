import { motion } from 'framer-motion'
import type { VoiceState } from '../../shared/voice-state'

interface Props {
  voiceState: VoiceState
  onManualTrigger: () => void
}

const STATE_CONFIG: Record<
  VoiceState,
  { color: string; label: string; speed: number; hint: string }
> = {
  idle: { color: '#38bdf8', label: "say “hey jarvis”", speed: 2.6, hint: 'Click to talk now' },
  listening: { color: '#e0f7ff', label: 'listening...', speed: 1.1, hint: 'Listening' },
  thinking: { color: '#f5a623', label: 'thinking...', speed: 0.8, hint: 'Click to cancel' },
  speaking: { color: '#4ade80', label: 'speaking...', speed: 1.4, hint: 'Click to stop' }
}

export default function StatusOrb({ voiceState, onManualTrigger }: Props): JSX.Element {
  const { color, label, speed, hint } = STATE_CONFIG[voiceState]

  return (
    <div className="orb-view">
      <button className="orb-view__hit" onClick={onManualTrigger} title={hint}>
        <div style={{ position: 'relative', width: 140, height: 140 }}>
          {[0, 1, 2].map((i) => (
            <motion.div
              key={i}
              style={{
                position: 'absolute',
                inset: 0,
                borderRadius: '50%',
                border: `1px solid ${color}`
              }}
              animate={{
                scale: [1, 1.6, 1],
                opacity: [0.6, 0, 0.6]
              }}
              transition={{
                duration: speed,
                repeat: Infinity,
                delay: i * (speed / 3),
                ease: 'easeInOut'
              }}
            />
          ))}
          <motion.div
            style={{
              position: 'absolute',
              inset: 40,
              borderRadius: '50%',
              background: color,
              boxShadow: `0 0 32px ${color}`
            }}
            animate={{ opacity: [0.75, 1, 0.75] }}
            transition={{ duration: speed, repeat: Infinity, ease: 'easeInOut' }}
          />
        </div>
      </button>
      <div className="orb-view__label">{label}</div>
    </div>
  )
}

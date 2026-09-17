import { motion } from 'framer-motion'
import ChatLog from './ChatLog'
import type { ChatMessage } from '../types'

interface Props {
  messages: ChatMessage[]
  streamingText: string
  onClose: () => void
}

export default function TranscriptPanel({ messages, streamingText, onClose }: Props): JSX.Element {
  return (
    <motion.div
      className="transcript-panel"
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 12 }}
      transition={{ duration: 0.2 }}
    >
      <div className="transcript-panel__header">
        <span>transcript</span>
        <button className="hud-btn" title="Minimize transcript" onClick={onClose}>
          −
        </button>
      </div>
      <ChatLog messages={messages} streamingText={streamingText} />
    </motion.div>
  )
}

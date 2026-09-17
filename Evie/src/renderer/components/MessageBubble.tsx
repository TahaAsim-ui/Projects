import { motion } from 'framer-motion'
import type { ChatMessage } from '../types'

interface Props extends ChatMessage {
  streaming?: boolean
}

export default function MessageBubble({ role, content, streaming }: Props): JSX.Element {
  const roleLabel = role === 'user' ? 'you' : role === 'assistant' ? 'jarvis' : 'error'

  return (
    <motion.div
      className={`bubble bubble--${role}`}
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25, ease: 'easeOut' }}
    >
      <span className="bubble__role">{roleLabel}</span>
      {content}
      {streaming && <span className="bubble__cursor" />}
    </motion.div>
  )
}

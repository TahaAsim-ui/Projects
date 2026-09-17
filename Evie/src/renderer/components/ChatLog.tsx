import { useEffect, useRef } from 'react'
import MessageBubble from './MessageBubble'
import type { ChatMessage } from '../types'

interface Props {
  messages: ChatMessage[]
  streamingText: string
}

export default function ChatLog({ messages, streamingText }: Props): JSX.Element {
  const bottomRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, streamingText])

  return (
    <div className="chat-log">
      {messages.map((m, i) => (
        <MessageBubble key={i} role={m.role} content={m.content} />
      ))}
      {streamingText && <MessageBubble role="assistant" content={streamingText} streaming />}
      <div ref={bottomRef} />
    </div>
  )
}

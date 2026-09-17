import { useState } from 'react'

interface Props {
  disabled: boolean
  onSubmit: (text: string) => void
}

export default function InputBar({ disabled, onSubmit }: Props): JSX.Element {
  const [value, setValue] = useState('')

  function handleSubmit(e: React.FormEvent): void {
    e.preventDefault()
    const trimmed = value.trim()
    if (!trimmed || disabled) return
    onSubmit(trimmed)
    setValue('')
  }

  return (
    <form className="input-bar" onSubmit={handleSubmit}>
      <input
        className="input-bar__field"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder={disabled ? 'jarvis is thinking…' : 'ask jarvis anything…'}
        disabled={disabled}
        autoFocus
      />
      <button className="input-bar__send" type="submit" disabled={disabled || !value.trim()} title="Send">
        ➤
      </button>
    </form>
  )
}

import { useEffect, useState } from 'react'

interface Status {
  hostname: string
  platform: string
  memUsedPct: number
}

export default function SystemStatus(): JSX.Element | null {
  const [status, setStatus] = useState<Status | null>(null)

  useEffect(() => {
    let cancelled = false
    async function poll(): Promise<void> {
      const result = await window.api.getSystemStatus()
      if (!cancelled) setStatus(result)
    }
    poll()
    const id = setInterval(poll, 4000)
    return () => {
      cancelled = true
      clearInterval(id)
    }
  }, [])

  if (!status) return null

  return (
    <div className="sys-status">
      <div className="sys-status__row">
        <span className="sys-status__label">host</span>
        <span>{status.hostname}</span>
      </div>
      <div className="sys-status__row">
        <span className="sys-status__label">mem</span>
        <div className="sys-status__bar">
          <div className="sys-status__bar-fill" style={{ width: `${status.memUsedPct}%` }} />
        </div>
        <span>{status.memUsedPct}%</span>
      </div>
    </div>
  )
}

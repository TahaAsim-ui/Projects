import spawn from 'cross-spawn'
import type { ChildProcess } from 'node:child_process'
import { createInterface } from 'node:readline'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = fileURLToPath(new URL('.', import.meta.url))
// out/main -> project root
const PROJECT_ROOT = join(__dirname, '../..')
const PYTHON_BIN = join(PROJECT_ROOT, '.venv', 'Scripts', 'python.exe')
const WORKER_SCRIPT = join(PROJECT_ROOT, 'voice', 'worker.py')

export type VoiceWorkerEvent =
  | { type: 'wake' }
  | { type: 'speech_end' }
  | { type: 'transcript'; text: string }
  | { type: 'no_speech' }
  | { type: 'interrupt' }
  | { type: 'error'; message: string }

export class VoiceWorker {
  private child: ChildProcess | null = null

  start(onEvent: (event: VoiceWorkerEvent) => void): void {
    this.child = spawn(PYTHON_BIN, [WORKER_SCRIPT])

    const rl = createInterface({ input: this.child.stdout! })
    rl.on('line', (line) => {
      if (!line.trim()) return
      let evt: Record<string, unknown>
      try {
        evt = JSON.parse(line)
      } catch {
        return
      }
      if (evt.type === 'wake' || evt.type === 'speech_end' || evt.type === 'no_speech' || evt.type === 'interrupt') {
        onEvent({ type: evt.type as 'wake' | 'speech_end' | 'no_speech' | 'interrupt' })
      } else if (evt.type === 'transcript' && typeof evt.text === 'string' && evt.text.trim()) {
        onEvent({ type: 'transcript', text: evt.text })
      } else if (evt.type === 'error' && typeof evt.message === 'string') {
        onEvent({ type: 'error', message: evt.message })
      }
    })

    this.child.on('error', (err) => {
      onEvent({ type: 'error', message: `Failed to start voice worker: ${err.message}` })
    })

    this.child.on('exit', (code) => {
      if (code !== 0 && code !== null) {
        onEvent({ type: 'error', message: `Voice worker exited unexpectedly (code ${code})` })
      }
    })
  }

  triggerManually(): void {
    this.child?.stdin?.write(JSON.stringify({ cmd: 'trigger' }) + '\n')
  }

  startInterruptWatch(): void {
    this.child?.stdin?.write(JSON.stringify({ cmd: 'watch_interrupt' }) + '\n')
  }

  stopInterruptWatch(): void {
    this.child?.stdin?.write(JSON.stringify({ cmd: 'stop_watch' }) + '\n')
  }

  // Opens a brief window where any real speech is treated as a direct
  // follow-up, no wake word needed — see voice/worker.py's STATE_GRACE.
  startGraceListen(): void {
    this.child?.stdin?.write(JSON.stringify({ cmd: 'grace_listen' }) + '\n')
  }

  // Push-to-talk: begins recording immediately (no wake word, no VAD wait)
  // and pre-empts whatever the worker was doing — see STATE_PTT.
  startPushToTalk(): void {
    this.child?.stdin?.write(JSON.stringify({ cmd: 'ptt_start' }) + '\n')
  }

  stopPushToTalk(): void {
    this.child?.stdin?.write(JSON.stringify({ cmd: 'ptt_stop' }) + '\n')
  }

  stop(): void {
    this.child?.kill()
    this.child = null
  }
}

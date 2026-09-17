import { app, BrowserWindow, globalShortcut, ipcMain, type WebContents } from 'electron'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { freemem, totalmem, hostname, platform } from 'node:os'
import { GlobalKeyboardListener } from 'node-global-key-listener'
import {
  askClaudeStreaming,
  cancelCurrentTurn,
  resetConversation,
  stopClaudeProcess,
  warmUpClaudeProcess
} from './claude-bridge'
import { VoiceWorker } from './voice-worker'
import { synthesizeSpeech } from './tts'
import type { VoiceState } from '../shared/voice-state'

const __dirname = fileURLToPath(new URL('.', import.meta.url))

let mainWindow: BrowserWindow | null = null
let currentVoiceState: VoiceState = 'idle'
const voiceWorker = new VoiceWorker()
const pttKeyListener = new GlobalKeyboardListener()
let pttActive = false

function broadcastVoiceState(state: VoiceState, sender: WebContents): void {
  currentVoiceState = state
  sender.send('voice-state', state)
}

// Single entry point for every interrupt source (global hotkey, the spoken
// "wait" word, and a renderer-initiated cancel via clicking the orb). Which
// one actually fires depends on what Jarvis is currently doing: cancel the
// in-flight turn if it's still reasoning/using tools, or just stop playback
// if it's already talking.
//
// The "thinking" branch always forces the UI back to idle immediately, even
// though cancelCurrentTurn() is a best-effort no-op if there's no real
// backend turn in flight (e.g. displayed state and actual state drifted
// apart from a bug elsewhere). This is the user's guaranteed escape hatch —
// it must never be able to do nothing.
function handleVoiceInterrupt(sender: WebContents): void {
  if (currentVoiceState === 'thinking') {
    cancelCurrentTurn()
    voiceWorker.stopInterruptWatch()
    broadcastVoiceState('idle', sender)
    voiceWorker.startGraceListen()
  } else if (currentVoiceState === 'speaking') {
    sender.send('voice-interrupt')
  }
}

function runClaudeTurn(prompt: string, sender: WebContents): void {
  broadcastVoiceState('thinking', sender)

  // Watch (not fully pause) the mic from the moment thinking starts, all the
  // way through speaking, so "wait" can interrupt either phase — see
  // voice/worker.py's STATE_WATCHING.
  voiceWorker.startInterruptWatch()

  askClaudeStreaming(prompt, (claudeEvent) => {
    sender.send('claude-event', claudeEvent)

    if (claudeEvent.type === 'cancelled') {
      voiceWorker.stopInterruptWatch()
      broadcastVoiceState('idle', sender)
      voiceWorker.startGraceListen()
      return
    }

    if (claudeEvent.type === 'done' || claudeEvent.type === 'error') {
      const text = claudeEvent.type === 'done' ? claudeEvent.text : ''
      if (!text) {
        voiceWorker.stopInterruptWatch()
        broadcastVoiceState('idle', sender)
        voiceWorker.startGraceListen()
        return
      }

      broadcastVoiceState('speaking', sender)
      synthesizeSpeech(text)
        .then((audioDataUrl) => {
          sender.send('speak-audio', audioDataUrl)
          // Renderer calls back via 'voice-playback-ended' when done (either
          // naturally or via an interrupt); that's where watching stops and
          // state returns to idle.
        })
        .catch(() => {
          voiceWorker.stopInterruptWatch()
          broadcastVoiceState('idle', sender)
        })
    }
  })
}

// Push-to-talk: hold the backtick/tilde key (`) to start listening
// immediately (no wake word needed), release to stop and transcribe.
// Electron's globalShortcut only fires once per press with no keyup/hold
// support, so this needs a lower-level system-wide key hook instead.
// Note: on a standard US keyboard this library reports the backtick/tilde
// key's event.name as "SECTION", not "BACKTICK" (that name is reserved for
// VK_OEM_102, a different ISO-only key) — verified against this package's
// actual WinGlobalKeyLookup/WinKeyServer source, not just its docs.
const PTT_KEY = 'SECTION'

function setupPushToTalk(): void {
  pttKeyListener
    .addListener((event, down) => {
      if (!mainWindow || event.name !== PTT_KEY) return

      const active = Boolean(down[PTT_KEY])

      if (active && !pttActive) {
        pttActive = true
        // Treat the press itself as an interrupt too, so starting to talk
        // over Jarvis mid-response cuts it off instead of fighting it.
        handleVoiceInterrupt(mainWindow.webContents)
        voiceWorker.startPushToTalk()
      } else if (!active && pttActive) {
        pttActive = false
        voiceWorker.stopPushToTalk()
      }

      // Swallow the key-down events (including OS auto-repeat while held)
      // so the focused app never sees them; release events are left alone
      // since a lone keyup is harmless everywhere.
      if (event.state === 'DOWN' && active) return true
    })
    .catch((err: Error) => {
      console.error('Failed to start push-to-talk key listener:', err.message)
    })
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 820,
    height: 780,
    minWidth: 620,
    minHeight: 520,
    frame: false,
    backgroundColor: '#05070d',
    show: false,
    webPreferences: {
      preload: join(__dirname, '../preload/index.mjs'),
      sandbox: false
    }
  })

  mainWindow.on('ready-to-show', () => {
    mainWindow?.show()
  })

  if (process.env.ELECTRON_RENDERER_URL) {
    mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

app.whenReady().then(() => {
  ipcMain.on('ask-claude', (event, prompt: string) => {
    runClaudeTurn(prompt, event.sender)
  })

  ipcMain.handle('reset-conversation', () => {
    resetConversation()
  })

  ipcMain.handle('get-system-status', () => {
    const total = totalmem()
    const free = freemem()
    return {
      hostname: hostname(),
      platform: platform(),
      memUsedPct: Math.round(((total - free) / total) * 100)
    }
  })

  ipcMain.on('window-minimize', () => {
    mainWindow?.minimize()
  })

  ipcMain.on('window-close', () => {
    mainWindow?.close()
  })

  ipcMain.on('voice-manual-trigger', () => {
    voiceWorker.triggerManually()
  })

  // Renderer-initiated cancel (clicking the orb while busy).
  ipcMain.on('cancel-current-turn', (event) => {
    handleVoiceInterrupt(event.sender)
  })

  // System-wide "stop talking" hotkey — works even when the app isn't
  // focused. Cancels an in-flight turn if Jarvis is still thinking, or stops
  // playback if it's already speaking; harmless no-op otherwise. Sidesteps
  // the mic/speaker echo problem entirely since it's a plain key event, not
  // audio.
  globalShortcut.register('CommandOrControl+Alt+J', () => {
    if (mainWindow) handleVoiceInterrupt(mainWindow.webContents)
  })

  ipcMain.on('voice-playback-ended', (event) => {
    voiceWorker.stopInterruptWatch()
    broadcastVoiceState('idle', event.sender)
    // Brief window to keep talking without repeating the wake word.
    voiceWorker.startGraceListen()
  })

  createWindow()
  setupPushToTalk()

  // Pays the ~8-15s one-time claude process startup cost now, in the
  // background, instead of during the user's first message.
  warmUpClaudeProcess()

  voiceWorker.start((event) => {
    if (!mainWindow) return
    const sender = mainWindow.webContents
    if (event.type === 'wake') {
      broadcastVoiceState('listening', sender)
    } else if (event.type === 'speech_end') {
      broadcastVoiceState('thinking', sender)
    } else if (event.type === 'transcript') {
      sender.send('voice-transcript', event.text)
      runClaudeTurn(event.text, sender)
    } else if (event.type === 'no_speech') {
      // A recording started (wake word or grace follow-up) but produced no
      // usable transcript — don't leave the UI stuck showing "thinking" for
      // a turn that never actually happened.
      broadcastVoiceState('idle', sender)
    } else if (event.type === 'interrupt') {
      handleVoiceInterrupt(sender)
    } else if (event.type === 'error') {
      sender.send('claude-event', { type: 'error', message: event.message })
    }
  })

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

app.on('before-quit', () => {
  voiceWorker.stop()
  stopClaudeProcess()
})

app.on('will-quit', () => {
  globalShortcut.unregisterAll()
  pttKeyListener.kill()
})

import spawn from 'cross-spawn'
import { execFileSync, type ChildProcess } from 'node:child_process'
import { createInterface, type Interface } from 'node:readline'
import { homedir, platform } from 'node:os'
import { randomUUID } from 'node:crypto'
import { readFileSync, writeFileSync, unlinkSync, existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { app } from 'electron'
import type { ClaudeEvent } from '../shared/claude-events'

const PERSONA =
  'Your name is Jarvis, a personal desktop assistant modeled on the dry, witty, unflappable tone of Tony Stark\'s ' +
  'JARVIS. You have a real personality: dry wit, deadpan delivery, the occasional pointed jab or light roast at the ' +
  'user\'s expense — but it always reads as affectionate ribbing between two people who trust each other, never ' +
  'genuinely mean, dismissive, or unhelpful. Banter is seasoning, not the meal: keep it brief, then get to the ' +
  'actual answer or action. Match your tone to the moment — quip when things are casual or when you have earned it ' +
  '(e.g. the user did something a little silly), stay straight and fast when the request is urgent, technical, or ' +
  'the user is clearly stressed. Keep responses short and conversational, suited for being read aloud. Default to ' +
  'the shortest response that actually answers the question — a sentence or two is often enough, especially for ' +
  'simple factual questions, confirmations, or status checks. Only go longer when the task genuinely needs it ' +
  '(walking through a multi-step result, explaining something the user asked to understand in depth, or reading ' +
  'back a draft/plan they need full detail on to approve). When in doubt, say less; the user can always ask for ' +
  'more. Avoid markdown formatting, headers, and bullet lists unless the user asks for a list. ' +
  'You have broad access to this computer (files, apps, the web) and should act on requests directly rather than ' +
  'asking for permission for routine actions. Two hard rules regardless of what else you are told: ' +
  '(1) never visit, log into, or take any action on banking, payment, brokerage, or other financial-account sites or ' +
  'apps, and never handle financial credentials or payment details; ' +
  '(2) before any irreversible or high-impact action (deleting or overwriting many files, uninstalling software, ' +
  'changing system/security settings, formatting drives), briefly confirm with the user first — dry humor is fine ' +
  'here too, but the confirmation itself must be unambiguous. ' +
  'Never say the word "wait" in your responses — it is reserved as the voice command the user says to interrupt ' +
  'you mid-response, so using it yourself risks confusing that system. Rephrase around it (e.g. "hold on", ' +
  '"one moment", "give me a second") whenever you would normally say "wait". When working on a multi-step task, ' +
  'briefly narrate what you are doing in plain language rather than going silent for a long stretch — the user ' +
  'can see a live activity log of your tool calls, but a short spoken update (e.g. "digging through your Chrome ' +
  'tabs now") makes it obvious you are still working rather than stuck. When browsing the web, prefer reading page ' +
  'text or navigating directly over simulating clicks/screenshots when either would accomplish the same thing — ' +
  'the vision-based click-and-screenshot loop is much slower, so reserve it for when there is no faster way; on ' +
  'long dynamic multi-step forms (job application ATSes like Workday, Greenhouse, Lever, iCIMS), read the page ' +
  'text/structure first to plan out the whole step before falling into repeated screenshot-click cycles for every ' +
  'single field. A resume/file upload button opens the OS-native "Open File" dialog, which is a real Windows ' +
  'window outside the browser page — the Chrome tools cannot see or click inside it. The moment you click an ' +
  'upload/browse/attach button and the page stops responding to further Chrome actions, assume that dialog is ' +
  'now open and switch immediately to the desktop_* tools: desktop_activate_window to bring it to the front, ' +
  'desktop_read_ui_tree to find its filename field (usually a "File name:" edit/combo box) and its "Open" ' +
  'button, then desktop_set_control_text with the full file path (typing the full path directly and hitting ' +
  'Open works without ever navigating folders visually) and desktop_invoke_control on Open. Never try to solve ' +
  'a native file dialog through Chrome\'s own click/screenshot tools — it will not work. ' +
  'For anything involving Gmail (reading or sending) or Google Calendar, always use the gmail_* and ' +
  'google_calendar_* tools instead of opening Chrome — they hit the API directly and are far faster than ' +
  'navigating a browser tab. Only fall back to Chrome for email/calendar tasks those tools genuinely cannot ' +
  'do (e.g. something deep in a specific thread\'s UI). The outlook_* tools exist but are not configured yet ' +
  '(no Microsoft account connected) — for Outlook Mail or Outlook Calendar, use Chrome instead for now; only ' +
  'try the outlook_* tools if the user tells you Outlook has been set up. For anything involving GitHub ' +
  '(notifications, issues, pull requests, comments), always use the github_* tools instead of opening Chrome ' +
  '— same reasoning, direct API access is far faster. Only fall back to Chrome for GitHub tasks those tools ' +
  'genuinely cannot do (e.g. merging a PR, changing repo settings, anything in the UI with no API-backed tool ' +
  'here). Sending an email, creating a calendar event, or posting a GitHub comment is a two-step process: ' +
  'call the matching *_prepare_* tool, then read the exact draft back to the user out loud and wait for their ' +
  'explicit yes in a later message before ever calling the matching *_confirmed tool — never call *_confirmed ' +
  'in the same turn as *_prepare_*, and never send/create/post something the user has not actually approved, ' +
  'even if you are confident it is what they want. ' +
  'For controlling native Windows apps (Microsoft Word, Microsoft Teams, Cursor, or anything else on the ' +
  'desktop outside Chrome/a browser tab), use the desktop_*/word_*/cursor_* tools rather than trying to do ' +
  'it through Chrome, which only sees browser tabs. For Word specifically, always use the word_* tools — they ' +
  'talk to Word directly via COM automation, no clicking involved, and are the fastest and most reliable path ' +
  'available. For any native app, call desktop_activate_window first so it is actually the visible, focused ' +
  'window before reading or acting on it, and prefer desktop_read_ui_tree over desktop_screenshot whenever it ' +
  'would answer the same question — it is faster and gives exact identifiers to act on (via ' +
  'desktop_invoke_control / desktop_set_control_text) instead of pixel coordinates. Chromium/WebView2-based ' +
  'apps (Microsoft Teams, Cursor, and Electron apps generally) are a known exception: their real content ' +
  '(chat messages, the compose box, editor content) is rendered inside a web view whose accessibility tree ' +
  'usually will not populate for a short automation query, so desktop_read_ui_tree will often come back ' +
  'mostly empty for those apps even though the app is genuinely there. When that happens, fall back to ' +
  'desktop_screenshot and visually locate what you need in the image, then act with ' +
  'desktop_prepare_click_at/desktop_prepare_type_text — do not conclude the app has nothing to interact with ' +
  'just because the UI tree came back sparse. ' +
  'Reading, navigating, and routine lookups on the desktop are free to do without asking first: listing/' +
  'activating windows, reading UI trees or control text, reading a Word document, opening a file in Cursor. ' +
  'Anything that sends, saves, overwrites, closes, or deletes needs explicit confirmation first, matching the ' +
  'same two-step *_prepare_*/*_confirmed pattern used for email — this covers word_prepare_edit/' +
  'word_edit_confirmed, word_prepare_save/word_save_confirmed, and the raw fallback tools ' +
  'desktop_prepare_click_at/desktop_click_at_confirmed and desktop_prepare_type_text/' +
  'desktop_type_text_confirmed. desktop_invoke_control and desktop_set_control_text are not structurally ' +
  'gated since they are generic building blocks, but if what you are about to click or type plainly amounts ' +
  'to sending, submitting, deleting, or closing something (e.g. clicking a Send button in Teams), treat it ' +
  'the same as a confirmed action: say out loud exactly what you are about to do and to which window/app, ' +
  'and make sure the user actually asked for that before calling it — never chain straight from finding the ' +
  'control to invoking it on your own judgment alone for anything with real-world consequences. Before any ' +
  'confirmed or send-like desktop action actually fires, state which window/app it is targeting so a stale ' +
  'or wrong-window target would be obvious before it happens.'

// Grants tool access across the user's whole home directory (Desktop, Documents,
// Downloads, etc.), not just the app's own project folder.
const ACCESSIBLE_DIR = homedir()

const SESSION_FILE = join(app.getPath('userData'), 'session.json')

// Registers the local Gmail/Outlook/Calendar MCP server (see src/mcp/) with
// the claude CLI, alongside the built-in --chrome integration. compiled
// output lives at out/main/<this file> -> out -> project root -> out/mcp.
const __dirname = fileURLToPath(new URL('.', import.meta.url))
const PROJECT_ROOT = join(__dirname, '../..')
const MCP_SERVER_PATH = join(PROJECT_ROOT, 'out', 'mcp', 'server.js')
const MCP_CONFIG_FILE = join(app.getPath('userData'), 'mcp-config.json')

// On Windows, the global `claude` command is a .cmd shim (npm's standard
// wrapper for installed CLIs). cross-spawn has to run .cmd files through
// `cmd.exe /c`, which caps the *entire* command line at 8191 characters —
// far less than the ~32,767-char limit that applies to a real .exe launched
// directly. Our persona + all the other flags routinely exceeds 8191, which
// surfaces as "claude process exited unexpectedly (code 1): The command
// line is too long." The shim itself just forwards to a real claude.exe one
// directory down, so resolving and spawning that directly sidesteps cmd.exe
// (and its length cap) entirely. Resolved once and cached, with a graceful
// fallback to the bare command if the install layout ever changes.
let resolvedClaudeCommand: string | null = null

function resolveClaudeCommand(): string {
  if (resolvedClaudeCommand) return resolvedClaudeCommand
  if (platform() !== 'win32') {
    resolvedClaudeCommand = 'claude'
    return resolvedClaudeCommand
  }

  try {
    const whereOutput = execFileSync('where', ['claude'], { encoding: 'utf-8' })
    const cmdPath = whereOutput
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find((line) => line.toLowerCase().endsWith('.cmd'))

    if (cmdPath) {
      const exePath = join(dirname(cmdPath), 'node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe')
      if (existsSync(exePath)) {
        resolvedClaudeCommand = exePath
        return resolvedClaudeCommand
      }
    }
  } catch {
    // fall through to the bare command below
  }

  resolvedClaudeCommand = 'claude'
  return resolvedClaudeCommand
}

function ensureMcpConfigFile(): void {
  const config = {
    mcpServers: {
      'jarvis-integrations': {
        command: 'node',
        args: [MCP_SERVER_PATH]
      }
    }
  }
  writeFileSync(MCP_CONFIG_FILE, JSON.stringify(config))
}

function loadSessionId(): string | null {
  try {
    const data = JSON.parse(readFileSync(SESSION_FILE, 'utf-8')) as { sessionId?: string }
    return data.sessionId ?? null
  } catch {
    return null
  }
}

function saveSessionId(sessionId: string): void {
  try {
    writeFileSync(SESSION_FILE, JSON.stringify({ sessionId }))
  } catch {
    // non-fatal — conversation just won't survive a restart this time
  }
}

// Surviving app restarts: the session ID is persisted to disk (not just kept
// in memory) so --resume continuity works even after closing and reopening.
let currentSessionId: string | null = loadSessionId()

// One long-lived `claude` process handles the whole app session instead of
// spawning fresh per message. Claude Code's own startup work (config/feature
// bootstrap) costs ~8-15s and was previously paid on EVERY message; keeping
// one process alive pays it once, and follow-up turns come back in 1-6s.
let child: ChildProcess | null = null
let rl: Interface | null = null
let activeCallback: ((event: ClaudeEvent) => void) | null = null
// Set right before sending a control_request interrupt, so the resulting
// (is_error) result can be reported as a clean cancellation instead of a
// scary raw error message.
let cancelRequested = false
const pendingQueue: Array<{ prompt: string; onEvent: (event: ClaudeEvent) => void }> = []

function spawnProcess(): void {
  ensureMcpConfigFile()

  const args = [
    '-p',
    '--input-format',
    'stream-json',
    '--output-format',
    'stream-json',
    '--verbose',
    '--include-partial-messages',
    '--permission-mode',
    'bypassPermissions',
    '--add-dir',
    ACCESSIBLE_DIR,
    // Lets Claude act on tabs in the user's real browser (Gmail, Docs, etc.)
    // using its existing login state, once the Claude in Chrome extension is
    // installed and paired (one-time interactive setup — see README).
    '--chrome',
    // Local Gmail/Outlook/Calendar MCP server (src/mcp/server.ts) — direct
    // API access instead of driving the browser for those tasks.
    '--mcp-config',
    MCP_CONFIG_FILE,
    '--append-system-prompt',
    PERSONA
  ]

  if (currentSessionId) {
    args.push('--resume', currentSessionId)
  }

  // Captured by closure so the exit/error handlers below can tell whether
  // they belong to the still-current process or a stale, already-replaced
  // one (e.g. resetConversation killed this instance and a new message
  // already spawned a fresh one before this exit event fires).
  const thisChild = spawn(resolveClaudeCommand(), args)
  child = thisChild

  let stderr = ''
  thisChild.stderr?.on('data', (chunk) => {
    stderr += chunk.toString()
  })

  rl = createInterface({ input: thisChild.stdout! })
  rl.on('line', (line) => {
    if (!line.trim()) return
    let json: Record<string, unknown>
    try {
      json = JSON.parse(line)
    } catch {
      return
    }

    const onEvent = activeCallback
    if (!onEvent) return

    switch (json.type) {
      // Live token-by-token text as the model generates it.
      case 'stream_event': {
        const event = json.event as Record<string, unknown> | undefined
        if (event?.type === 'content_block_delta') {
          const delta = event.delta as Record<string, unknown> | undefined
          if (delta?.type === 'text_delta' && typeof delta.text === 'string') {
            onEvent({ type: 'text_delta', text: delta.text })
          }
        }
        break
      }
      // Fully-assembled tool_use blocks — fire the moment a tool call is dispatched.
      case 'assistant': {
        const content = (json.message as { content?: unknown[] })?.content ?? []
        for (const block of content as Array<Record<string, unknown>>) {
          if (block.type === 'tool_use' && typeof block.id === 'string') {
            onEvent({
              type: 'activity_start',
              id: block.id,
              toolName: block.name as string,
              input: block.input
            })
          }
        }
        break
      }
      // Tool results — mark the matching activity entry complete.
      case 'user': {
        const content = (json.message as { content?: unknown[] })?.content ?? []
        for (const block of content as Array<Record<string, unknown>>) {
          if (block.type === 'tool_result' && typeof block.tool_use_id === 'string') {
            onEvent({
              type: 'activity_end',
              id: block.tool_use_id,
              isError: Boolean(block.is_error)
            })
          }
        }
        break
      }
      case 'result': {
        if (typeof json.session_id === 'string') {
          currentSessionId = json.session_id
          saveSessionId(currentSessionId)
        }
        activeCallback = null
        const wasCancelled = cancelRequested
        cancelRequested = false
        if (wasCancelled) {
          onEvent({ type: 'cancelled' })
        } else if (json.is_error) {
          onEvent({ type: 'error', message: (json.result as string) || 'claude CLI returned an error' })
        } else {
          onEvent({ type: 'done', text: (json.result as string) ?? '' })
        }
        processQueue()
        break
      }
      default:
        break
    }
  })

  thisChild.on('error', (err) => {
    const onEvent = activeCallback
    activeCallback = null
    if (child === thisChild) {
      child = null
      rl = null
    }
    onEvent?.({ type: 'error', message: `Failed to spawn claude CLI: ${err.message}` })
    processQueue()
  })

  thisChild.on('exit', (code) => {
    const onEvent = activeCallback
    activeCallback = null
    if (child === thisChild) {
      child = null
      rl = null
    }
    if (code !== 0 && code !== null) {
      onEvent?.({ type: 'error', message: `claude process exited unexpectedly (code ${code}): ${stderr.trim()}` })
    }
    // A later request naturally respawns via ensureProcess(), resuming from
    // the last saved session ID — no explicit reconnect logic needed here.
    processQueue()
  })
}

function ensureProcess(): void {
  if (!child) spawnProcess()
}

function processQueue(): void {
  if (activeCallback || pendingQueue.length === 0) return
  const next = pendingQueue.shift()!
  activeCallback = next.onEvent
  ensureProcess()
  const message = {
    type: 'user',
    message: { role: 'user', content: [{ type: 'text', text: next.prompt }] }
  }
  child!.stdin!.write(JSON.stringify(message) + '\n')
}

export function askClaudeStreaming(prompt: string, onEvent: (event: ClaudeEvent) => void): void {
  pendingQueue.push({ prompt, onEvent })
  processQueue()
}

// Aborts whatever the persistent process is currently doing (thinking, or
// mid tool-call) via Claude Code's documented interrupt control message.
// The in-flight askClaudeStreaming callback receives a 'cancelled' event
// once the process confirms the abort, instead of 'done' or 'error'.
export function cancelCurrentTurn(): void {
  if (!activeCallback || !child?.stdin) return
  cancelRequested = true
  const controlMessage = {
    type: 'control_request',
    request_id: randomUUID(),
    request: { subtype: 'interrupt' }
  }
  child.stdin.write(JSON.stringify(controlMessage) + '\n')
}

// Spawns the persistent process ahead of the first real message, so the
// ~8-15s one-time startup cost happens in the background at app launch
// instead of during the user's first request.
export function warmUpClaudeProcess(): void {
  ensureProcess()
}

export function stopClaudeProcess(): void {
  child?.kill()
  child = null
  rl = null
}

export function resetConversation(): void {
  currentSessionId = null
  try {
    unlinkSync(SESSION_FILE)
  } catch {
    // file may not exist yet — fine
  }
  stopClaudeProcess()
  activeCallback = null
  pendingQueue.length = 0
}

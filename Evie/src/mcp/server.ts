import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { z } from 'zod'
import {
  searchGmail,
  prepareGmailSend,
  confirmGmailSend,
  listGoogleCalendarEvents,
  prepareGoogleCalendarEvent,
  confirmGoogleCalendarEvent
} from './google.js'
import {
  searchOutlookMail,
  prepareOutlookSend,
  confirmOutlookSend,
  listOutlookCalendarEvents,
  prepareOutlookCalendarEvent,
  confirmOutlookCalendarEvent
} from './microsoft.js'
import {
  listGitHubNotifications,
  searchGitHub,
  getGitHubItem,
  prepareGitHubComment,
  confirmGitHubComment
} from './github.js'
import {
  listWindows,
  activateWindow,
  readUiTree,
  invokeControl,
  setControlText,
  readControlText,
  takeScreenshot,
  prepareClickAt,
  confirmClickAt,
  prepareTypeText,
  confirmTypeText
} from './desktop.js'
import { openInCursor, openDiffInCursor } from './cursor.js'
import {
  openWordDocument,
  createWordDocument,
  readWordDocumentText,
  prepareWordEdit,
  confirmWordEdit,
  prepareWordSave,
  confirmWordSave
} from './word.js'

const server = new McpServer({ name: 'jarvis-integrations', version: '1.0.0' })

server.registerTool(
  'gmail_search',
  {
    description:
      'Search Gmail directly via the API — no browser needed, much faster than opening Chrome. ' +
      'Use Gmail search syntax, e.g. "newer_than:1d" for the last 24 hours, "is:unread", "from:someone@example.com".',
    inputSchema: {
      query: z.string().describe('Gmail search query, using Gmail search syntax'),
      maxResults: z.number().int().min(1).max(50).optional().describe('Max messages to return (default 20)')
    }
  },
  async ({ query, maxResults }) => {
    const results = await searchGmail(query, maxResults ?? 20)
    return { content: [{ type: 'text' as const, text: JSON.stringify(results, null, 2) }] }
  }
)

server.registerTool(
  'gmail_prepare_send',
  {
    description:
      'Stage an email to send via Gmail. Returns the draft and a draftId. Read the draft back to the user ' +
      'and get their explicit confirmation before ever calling gmail_send_confirmed — never call it in the ' +
      'same turn as this, and never send a draft the user has not actually approved.',
    inputSchema: {
      to: z.string().describe('Recipient email address'),
      subject: z.string(),
      body: z.string()
    }
  },
  async ({ to, subject, body }) => {
    const { draftId, draft } = prepareGmailSend({ to, subject, body })
    return { content: [{ type: 'text' as const, text: JSON.stringify({ draftId, draft }, null, 2) }] }
  }
)

server.registerTool(
  'gmail_send_confirmed',
  {
    description:
      'Actually sends a previously staged Gmail draft by id. Only call this after the user has explicitly ' +
      'confirmed, in a message sent after gmail_prepare_send was shown to them, that they want it sent.',
    inputSchema: {
      draftId: z.string().describe('The draftId returned by gmail_prepare_send')
    }
  },
  async ({ draftId }) => {
    try {
      const sent = await confirmGmailSend(draftId)
      return { content: [{ type: 'text' as const, text: `Sent: ${JSON.stringify(sent)}` }] }
    } catch (err) {
      return {
        content: [{ type: 'text' as const, text: `Failed to send: ${(err as Error).message}` }],
        isError: true
      }
    }
  }
)

server.registerTool(
  'google_calendar_list_events',
  {
    description:
      'List events on the user\'s primary Google Calendar directly via the API — no browser needed. ' +
      'Compute timeMin/timeMax yourself as ISO 8601 datetimes (e.g. for "today" use local midnight to midnight).',
    inputSchema: {
      timeMin: z.string().describe('ISO 8601 start of the range'),
      timeMax: z.string().describe('ISO 8601 end of the range'),
      maxResults: z.number().int().min(1).max(50).optional().describe('Max events to return (default 20)')
    }
  },
  async ({ timeMin, timeMax, maxResults }) => {
    const events = await listGoogleCalendarEvents(timeMin, timeMax, maxResults ?? 20)
    return { content: [{ type: 'text' as const, text: JSON.stringify(events, null, 2) }] }
  }
)

server.registerTool(
  'google_calendar_prepare_event',
  {
    description:
      'Stage a Google Calendar event to create. Returns the draft and a draftId. Read the draft back to the ' +
      'user and get their explicit confirmation before ever calling google_calendar_confirm_event — never call ' +
      'it in the same turn as this, and never create an event the user has not actually approved.',
    inputSchema: {
      title: z.string(),
      startDateTime: z.string().describe('ISO 8601 datetime, including timezone offset'),
      endDateTime: z.string().describe('ISO 8601 datetime, including timezone offset'),
      description: z.string().optional(),
      location: z.string().optional()
    }
  },
  async ({ title, startDateTime, endDateTime, description, location }) => {
    const { draftId, draft } = prepareGoogleCalendarEvent({ title, startDateTime, endDateTime, description, location })
    return { content: [{ type: 'text' as const, text: JSON.stringify({ draftId, draft }, null, 2) }] }
  }
)

server.registerTool(
  'google_calendar_confirm_event',
  {
    description:
      'Actually creates a previously staged calendar event by id. Only call this after the user has ' +
      'explicitly confirmed, in a message sent after google_calendar_prepare_event was shown to them, that ' +
      'they want it created.',
    inputSchema: {
      draftId: z.string().describe('The draftId returned by google_calendar_prepare_event')
    }
  },
  async ({ draftId }) => {
    try {
      const created = await confirmGoogleCalendarEvent(draftId)
      return { content: [{ type: 'text' as const, text: `Created: ${JSON.stringify(created)}` }] }
    } catch (err) {
      return {
        content: [{ type: 'text' as const, text: `Failed to create event: ${(err as Error).message}` }],
        isError: true
      }
    }
  }
)

server.registerTool(
  'outlook_search',
  {
    description:
      'Search Outlook Mail directly via Microsoft Graph — no browser needed, much faster than opening Chrome. ' +
      'Pass either `filter` (an OData $filter expression, e.g. "receivedDateTime ge 2026-08-03T00:00:00Z" for ' +
      '"last 24 hours" — compute the ISO timestamp yourself) for date/property filtering, or `search` for ' +
      'free-text search across subject/body/sender. Use one or the other, not both.',
    inputSchema: {
      filter: z.string().optional().describe('OData $filter expression'),
      search: z.string().optional().describe('Free-text search term'),
      maxResults: z.number().int().min(1).max(50).optional().describe('Max messages to return (default 20)')
    }
  },
  async ({ filter, search, maxResults }) => {
    const results = await searchOutlookMail({ filter, search, maxResults: maxResults ?? 20 })
    return { content: [{ type: 'text' as const, text: JSON.stringify(results, null, 2) }] }
  }
)

server.registerTool(
  'outlook_prepare_send',
  {
    description:
      'Stage an email to send via Outlook. Returns the draft and a draftId. Read the draft back to the user ' +
      'and get their explicit confirmation before ever calling outlook_send_confirmed — never call it in the ' +
      'same turn as this, and never send a draft the user has not actually approved.',
    inputSchema: {
      to: z.string().describe('Recipient email address'),
      subject: z.string(),
      body: z.string()
    }
  },
  async ({ to, subject, body }) => {
    const { draftId, draft } = prepareOutlookSend({ to, subject, body })
    return { content: [{ type: 'text' as const, text: JSON.stringify({ draftId, draft }, null, 2) }] }
  }
)

server.registerTool(
  'outlook_send_confirmed',
  {
    description:
      'Actually sends a previously staged Outlook draft by id. Only call this after the user has explicitly ' +
      'confirmed, in a message sent after outlook_prepare_send was shown to them, that they want it sent.',
    inputSchema: {
      draftId: z.string().describe('The draftId returned by outlook_prepare_send')
    }
  },
  async ({ draftId }) => {
    try {
      const sent = await confirmOutlookSend(draftId)
      return { content: [{ type: 'text' as const, text: `Sent: ${JSON.stringify(sent)}` }] }
    } catch (err) {
      return {
        content: [{ type: 'text' as const, text: `Failed to send: ${(err as Error).message}` }],
        isError: true
      }
    }
  }
)

server.registerTool(
  'outlook_calendar_list_events',
  {
    description:
      "List events on the user's Outlook Calendar directly via Microsoft Graph — no browser needed. " +
      'Compute startDateTime/endDateTime yourself as ISO 8601 datetimes (e.g. for "today" use local midnight to midnight).',
    inputSchema: {
      startDateTime: z.string().describe('ISO 8601 start of the range'),
      endDateTime: z.string().describe('ISO 8601 end of the range'),
      maxResults: z.number().int().min(1).max(50).optional().describe('Max events to return (default 20)')
    }
  },
  async ({ startDateTime, endDateTime, maxResults }) => {
    const events = await listOutlookCalendarEvents(startDateTime, endDateTime, maxResults ?? 20)
    return { content: [{ type: 'text' as const, text: JSON.stringify(events, null, 2) }] }
  }
)

server.registerTool(
  'outlook_calendar_prepare_event',
  {
    description:
      'Stage an Outlook Calendar event to create. Returns the draft and a draftId. Read the draft back to the ' +
      'user and get their explicit confirmation before ever calling outlook_calendar_confirm_event — never call ' +
      'it in the same turn as this, and never create an event the user has not actually approved.',
    inputSchema: {
      title: z.string(),
      startDateTime: z.string().describe('ISO 8601 datetime, no offset — pair with timeZone below'),
      endDateTime: z.string().describe('ISO 8601 datetime, no offset — pair with timeZone below'),
      timeZone: z.string().optional().describe('IANA time zone, e.g. "America/New_York" (defaults to UTC)'),
      description: z.string().optional(),
      location: z.string().optional()
    }
  },
  async ({ title, startDateTime, endDateTime, timeZone, description, location }) => {
    const { draftId, draft } = prepareOutlookCalendarEvent({
      title,
      startDateTime,
      endDateTime,
      timeZone,
      description,
      location
    })
    return { content: [{ type: 'text' as const, text: JSON.stringify({ draftId, draft }, null, 2) }] }
  }
)

server.registerTool(
  'outlook_calendar_confirm_event',
  {
    description:
      'Actually creates a previously staged Outlook Calendar event by id. Only call this after the user has ' +
      'explicitly confirmed, in a message sent after outlook_calendar_prepare_event was shown to them, that ' +
      'they want it created.',
    inputSchema: {
      draftId: z.string().describe('The draftId returned by outlook_calendar_prepare_event')
    }
  },
  async ({ draftId }) => {
    try {
      const created = await confirmOutlookCalendarEvent(draftId)
      return { content: [{ type: 'text' as const, text: `Created: ${JSON.stringify(created)}` }] }
    } catch (err) {
      return {
        content: [{ type: 'text' as const, text: `Failed to create event: ${(err as Error).message}` }],
        isError: true
      }
    }
  }
)

server.registerTool(
  'github_list_notifications',
  {
    description:
      'List the user\'s GitHub notifications directly via the API — no browser needed. Defaults to unread only.',
    inputSchema: {
      all: z.boolean().optional().describe('Include already-read notifications too (default false, unread only)'),
      maxResults: z.number().int().min(1).max(50).optional().describe('Max notifications to return (default 20)')
    }
  },
  async ({ all, maxResults }) => {
    const results = await listGitHubNotifications(all ?? false, maxResults ?? 20)
    return { content: [{ type: 'text' as const, text: JSON.stringify(results, null, 2) }] }
  }
)

server.registerTool(
  'github_search',
  {
    description:
      'Search GitHub issues and pull requests directly via the API — no browser needed. Use GitHub search ' +
      'syntax, e.g. "is:pr is:open review-requested:@me", "is:issue is:open assignee:@me", ' +
      '"repo:owner/name is:open". "@me" resolves to whichever account the configured token belongs to.',
    inputSchema: {
      query: z.string().describe('GitHub search query, using GitHub search syntax'),
      maxResults: z.number().int().min(1).max(50).optional().describe('Max results to return (default 20)')
    }
  },
  async ({ query, maxResults }) => {
    const results = await searchGitHub(query, maxResults ?? 20)
    return { content: [{ type: 'text' as const, text: JSON.stringify(results, null, 2) }] }
  }
)

server.registerTool(
  'github_get_item',
  {
    description:
      'Get full detail on a single GitHub issue or pull request — description, comments, labels, and for ' +
      'pull requests also merge status and review state. Use after github_search or github_list_notifications ' +
      'points at a specific item.',
    inputSchema: {
      owner: z.string().describe('Repo owner/org, e.g. "anthropics"'),
      repo: z.string().describe('Repo name, e.g. "claude-code"'),
      number: z.number().int().describe('Issue or pull request number')
    }
  },
  async ({ owner, repo, number }) => {
    const item = await getGitHubItem(owner, repo, number)
    return { content: [{ type: 'text' as const, text: JSON.stringify(item, null, 2) }] }
  }
)

server.registerTool(
  'github_prepare_comment',
  {
    description:
      'Stage a comment to post on a GitHub issue or pull request. Returns the draft and a draftId. Read the ' +
      'draft back to the user and get their explicit confirmation before ever calling github_comment_confirmed ' +
      '— never call it in the same turn as this, and never post a comment the user has not actually approved.',
    inputSchema: {
      owner: z.string().describe('Repo owner/org'),
      repo: z.string().describe('Repo name'),
      number: z.number().int().describe('Issue or pull request number'),
      body: z.string().describe('Comment text (Markdown supported)')
    }
  },
  async ({ owner, repo, number, body }) => {
    const { draftId, draft } = prepareGitHubComment({ owner, repo, number, body })
    return { content: [{ type: 'text' as const, text: JSON.stringify({ draftId, draft }, null, 2) }] }
  }
)

server.registerTool(
  'github_comment_confirmed',
  {
    description:
      'Actually posts a previously staged GitHub comment by id. Only call this after the user has explicitly ' +
      'confirmed, in a message sent after github_prepare_comment was shown to them, that they want it posted.',
    inputSchema: {
      draftId: z.string().describe('The draftId returned by github_prepare_comment')
    }
  },
  async ({ draftId }) => {
    try {
      const posted = await confirmGitHubComment(draftId)
      return { content: [{ type: 'text' as const, text: `Posted: ${JSON.stringify(posted)}` }] }
    } catch (err) {
      return {
        content: [{ type: 'text' as const, text: `Failed to post comment: ${(err as Error).message}` }],
        isError: true
      }
    }
  }
)

server.registerTool(
  'desktop_list_windows',
  {
    description:
      'List all top-level windows currently open on the desktop (title, process name, pid) — the starting ' +
      'point for finding a specific app to act on.'
  },
  async () => {
    const windows = await listWindows()
    return { content: [{ type: 'text' as const, text: JSON.stringify(windows, null, 2) }] }
  }
)

server.registerTool(
  'desktop_activate_window',
  {
    description:
      'Bring a window to the foreground by a substring of its title (case-insensitive), e.g. "Teams", ' +
      '"Word", "Cursor". Use desktop_list_windows first if unsure of the exact title. Do this before reading ' +
      'or acting on a window\'s controls so it is actually the visible, focused window.',
    inputSchema: {
      titleSubstring: z.string().describe('Substring to match against open window titles')
    }
  },
  async ({ titleSubstring }) => {
    const window = await activateWindow(titleSubstring)
    return { content: [{ type: 'text' as const, text: JSON.stringify(window, null, 2) }] }
  }
)

server.registerTool(
  'desktop_read_ui_tree',
  {
    description:
      'Read the UI Automation control tree of a window (by title substring) — names, automationIds, control ' +
      'types, enabled state, and bounding rectangles. This is how to "see" what is clickable/settable in a ' +
      'native app without a screenshot; prefer this over desktop_screenshot whenever it would answer the same ' +
      'question, since it is faster and gives exact identifiers to act on instead of pixel coordinates. ' +
      'Chromium/WebView2-based apps (Teams, Cursor, Electron apps generally) nest their real content many ' +
      'levels deep inside a single "Web content" branch — for those, first call this with a shallow maxDepth ' +
      '(the default) to find that branch\'s name, then call again with startAt set to it so the deeper walk ' +
      'only covers the relevant subtree instead of the whole window.',
    inputSchema: {
      titleSubstring: z.string().describe('Substring to match against the target window\'s title'),
      maxDepth: z.number().int().min(1).max(12).optional().describe('How many levels deep to walk (default 4)'),
      startAt: z
        .string()
        .optional()
        .describe(
          'Automation ID or name of a descendant element to start the walk from, instead of the window root ' +
            '— use this to drill into a specific branch (e.g. a Chromium "Web content" pane) found from an ' +
            'earlier shallow call'
        )
    }
  },
  async ({ titleSubstring, maxDepth, startAt }) => {
    const tree = await readUiTree(titleSubstring, maxDepth ?? 4, startAt)
    return { content: [{ type: 'text' as const, text: JSON.stringify(tree, null, 2) }] }
  }
)

server.registerTool(
  'desktop_invoke_control',
  {
    description:
      'Click/invoke a specific control in a window, identified by its automationId (preferred) or display ' +
      'name from desktop_read_ui_tree. Far more reliable than a raw coordinate click since it targets the ' +
      'actual element rather than a pixel position. If the control performs a send/submit/delete/close-style ' +
      'action, narrate what you are about to do and make sure the user has actually asked for it before calling this.',
    inputSchema: {
      titleSubstring: z.string().describe('Substring to match against the target window\'s title'),
      automationIdOrName: z.string().describe('The control\'s automationId or, failing that, its display name')
    }
  },
  async ({ titleSubstring, automationIdOrName }) => {
    const result = await invokeControl(titleSubstring, automationIdOrName)
    return { content: [{ type: 'text' as const, text: JSON.stringify(result, null, 2) }] }
  }
)

server.registerTool(
  'desktop_set_control_text',
  {
    description:
      'Set a text/edit control\'s value directly (e.g. typing into a compose box or text field), identified ' +
      'by automationId or name from desktop_read_ui_tree. This only fills in the field — it does not submit ' +
      'or send anything by itself; that requires a separate desktop_invoke_control call on the relevant ' +
      'button.',
    inputSchema: {
      titleSubstring: z.string().describe('Substring to match against the target window\'s title'),
      automationIdOrName: z.string().describe('The control\'s automationId or, failing that, its display name'),
      text: z.string().describe('The text to set')
    }
  },
  async ({ titleSubstring, automationIdOrName, text }) => {
    const result = await setControlText(titleSubstring, automationIdOrName, text)
    return { content: [{ type: 'text' as const, text: JSON.stringify(result, null, 2) }] }
  }
)

server.registerTool(
  'desktop_read_control_text',
  {
    description:
      'Read a specific control\'s current text/value, identified by automationId or name from desktop_read_ui_tree.',
    inputSchema: {
      titleSubstring: z.string().describe('Substring to match against the target window\'s title'),
      automationIdOrName: z.string().describe('The control\'s automationId or, failing that, its display name')
    }
  },
  async ({ titleSubstring, automationIdOrName }) => {
    const result = await readControlText(titleSubstring, automationIdOrName)
    return { content: [{ type: 'text' as const, text: JSON.stringify(result, null, 2) }] }
  }
)

server.registerTool(
  'desktop_screenshot',
  {
    description:
      'Take a screenshot of the entire desktop. Last resort for when desktop_read_ui_tree cannot identify ' +
      'the right element (e.g. a canvas/game/legacy app with no useful automation tree) — prefer the ' +
      'structured tools whenever they can answer the same question, since this is slower and gives pixel ' +
      'coordinates rather than exact targets.'
  },
  async () => {
    const { imageBase64 } = await takeScreenshot()
    return { content: [{ type: 'image' as const, data: imageBase64, mimeType: 'image/png' }] }
  }
)

server.registerTool(
  'desktop_prepare_click_at',
  {
    description:
      'Stage a raw click at specific screen coordinates — the last-resort fallback for when no ' +
      'desktop_read_ui_tree element can be targeted directly. Returns a draftId. Read back exactly what you ' +
      'are about to click (and why) and get explicit confirmation before ever calling ' +
      'desktop_click_at_confirmed — never call it in the same turn as this.',
    inputSchema: {
      x: z.number().int().describe('Screen x coordinate'),
      y: z.number().int().describe('Screen y coordinate')
    }
  },
  async ({ x, y }) => {
    const { draftId, draft } = prepareClickAt({ x, y })
    return { content: [{ type: 'text' as const, text: JSON.stringify({ draftId, draft }, null, 2) }] }
  }
)

server.registerTool(
  'desktop_click_at_confirmed',
  {
    description:
      'Actually performs a previously staged raw click by id. Only call this after the user has explicitly ' +
      'confirmed, in a message sent after desktop_prepare_click_at was shown to them, that they want it done.',
    inputSchema: {
      draftId: z.string().describe('The draftId returned by desktop_prepare_click_at')
    }
  },
  async ({ draftId }) => {
    try {
      const result = await confirmClickAt(draftId)
      return { content: [{ type: 'text' as const, text: `Clicked: ${JSON.stringify(result)}` }] }
    } catch (err) {
      return {
        content: [{ type: 'text' as const, text: `Failed to click: ${(err as Error).message}` }],
        isError: true
      }
    }
  }
)

server.registerTool(
  'desktop_prepare_type_text',
  {
    description:
      'Stage raw keystrokes to send to whatever control currently has focus — the last-resort fallback for ' +
      'when desktop_set_control_text cannot target the right element directly. Returns a draftId. Read back ' +
      'exactly what will be typed and get explicit confirmation before ever calling ' +
      'desktop_type_text_confirmed — never call it in the same turn as this.',
    inputSchema: {
      text: z.string().describe('The literal text to type into whatever control currently has focus')
    }
  },
  async ({ text }) => {
    const { draftId, draft } = prepareTypeText({ text })
    return { content: [{ type: 'text' as const, text: JSON.stringify({ draftId, draft }, null, 2) }] }
  }
)

server.registerTool(
  'desktop_type_text_confirmed',
  {
    description:
      'Actually sends the previously staged keystrokes by id. Only call this after the user has explicitly ' +
      'confirmed, in a message sent after desktop_prepare_type_text was shown to them, that they want it typed.',
    inputSchema: {
      draftId: z.string().describe('The draftId returned by desktop_prepare_type_text')
    }
  },
  async ({ draftId }) => {
    try {
      const result = await confirmTypeText(draftId)
      return { content: [{ type: 'text' as const, text: `Typed: ${JSON.stringify(result)}` }] }
    } catch (err) {
      return {
        content: [{ type: 'text' as const, text: `Failed to type: ${(err as Error).message}` }],
        isError: true
      }
    }
  }
)

server.registerTool(
  'cursor_open',
  {
    description:
      'Open a file or folder in Cursor via its CLI — fast and reliable for navigation, no UI clicking ' +
      'needed. Does not modify anything.',
    inputSchema: {
      path: z.string().describe('Absolute path to the file or folder to open'),
      line: z.number().int().optional().describe('Line number to jump to, if opening a specific file')
    }
  },
  async ({ path, line }) => {
    const result = await openInCursor(path, line)
    return { content: [{ type: 'text' as const, text: JSON.stringify(result, null, 2) }] }
  }
)

server.registerTool(
  'cursor_open_diff',
  {
    description: 'Open a diff view between two files in Cursor via its CLI. Does not modify anything.',
    inputSchema: {
      pathA: z.string().describe('Absolute path to the first file'),
      pathB: z.string().describe('Absolute path to the second file')
    }
  },
  async ({ pathA, pathB }) => {
    const result = await openDiffInCursor(pathA, pathB)
    return { content: [{ type: 'text' as const, text: JSON.stringify(result, null, 2) }] }
  }
)

server.registerTool(
  'word_open',
  {
    description:
      'Open a Word document by path directly via COM automation (no clicking) — attaches to Word if already ' +
      'running, otherwise starts a new visible instance. Does not modify the file.',
    inputSchema: {
      path: z.string().describe('Absolute path to the .docx/.doc file to open')
    }
  },
  async ({ path }) => {
    const doc = await openWordDocument(path)
    return { content: [{ type: 'text' as const, text: JSON.stringify(doc, null, 2) }] }
  }
)

server.registerTool(
  'word_create',
  {
    description: 'Create a new blank Word document via COM automation. Nothing is written to disk until saved.'
  },
  async () => {
    const doc = await createWordDocument()
    return { content: [{ type: 'text' as const, text: JSON.stringify(doc, null, 2) }] }
  }
)

server.registerTool(
  'word_read_text',
  {
    description: 'Read the full text of the currently active Word document via COM automation.'
  },
  async () => {
    const result = await readWordDocumentText()
    return { content: [{ type: 'text' as const, text: JSON.stringify(result, null, 2) }] }
  }
)

server.registerTool(
  'word_prepare_edit',
  {
    description:
      'Stage an edit to the currently active Word document — either inserting text at the end, or finding ' +
      'and replacing text. Returns a draftId. Read the exact change back to the user and get explicit ' +
      'confirmation before ever calling word_edit_confirmed — never call it in the same turn as this.',
    inputSchema: {
      action: z.enum(['insert', 'replace']).describe('"insert" appends text at the end; "replace" finds/replaces'),
      text: z.string().describe('Text to insert, or the replacement text for "replace"'),
      findText: z.string().optional().describe('Required when action is "replace": the text to find')
    }
  },
  async ({ action, text, findText }) => {
    const { draftId, draft } = prepareWordEdit({ action, text, findText })
    return { content: [{ type: 'text' as const, text: JSON.stringify({ draftId, draft }, null, 2) }] }
  }
)

server.registerTool(
  'word_edit_confirmed',
  {
    description:
      'Actually applies a previously staged Word edit by id. Only call this after the user has explicitly ' +
      'confirmed, in a message sent after word_prepare_edit was shown to them, that they want it applied.',
    inputSchema: {
      draftId: z.string().describe('The draftId returned by word_prepare_edit')
    }
  },
  async ({ draftId }) => {
    try {
      const result = await confirmWordEdit(draftId)
      return { content: [{ type: 'text' as const, text: `Applied: ${JSON.stringify(result)}` }] }
    } catch (err) {
      return {
        content: [{ type: 'text' as const, text: `Failed to apply edit: ${(err as Error).message}` }],
        isError: true
      }
    }
  }
)

server.registerTool(
  'word_prepare_save',
  {
    description:
      'Stage saving the currently active Word document — overwriting it in place, or saving to a new path. ' +
      'Returns a draftId. Read back exactly what will be saved and where, and get explicit confirmation ' +
      'before ever calling word_save_confirmed — never call it in the same turn as this, since overwriting a ' +
      'file is hard to undo.',
    inputSchema: {
      path: z.string().optional().describe('Save to this path instead of overwriting the current file')
    }
  },
  async ({ path }) => {
    const { draftId, draft } = prepareWordSave({ path })
    return { content: [{ type: 'text' as const, text: JSON.stringify({ draftId, draft }, null, 2) }] }
  }
)

server.registerTool(
  'word_save_confirmed',
  {
    description:
      'Actually performs a previously staged Word save by id. Only call this after the user has explicitly ' +
      'confirmed, in a message sent after word_prepare_save was shown to them, that they want it saved.',
    inputSchema: {
      draftId: z.string().describe('The draftId returned by word_prepare_save')
    }
  },
  async ({ draftId }) => {
    try {
      const result = await confirmWordSave(draftId)
      return { content: [{ type: 'text' as const, text: `Saved: ${JSON.stringify(result)}` }] }
    } catch (err) {
      return {
        content: [{ type: 'text' as const, text: `Failed to save: ${(err as Error).message}` }],
        isError: true
      }
    }
  }
)

const transport = new StdioServerTransport()
await server.connect(transport)

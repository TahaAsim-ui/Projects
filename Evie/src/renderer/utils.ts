export function shortenPath(path: unknown): string {
  if (typeof path !== 'string') return ''
  const parts = path.split(/[/\\]/).filter(Boolean)
  return parts.slice(-2).join('/')
}

// Best-effort label for a browser computer-use action, since the exact input
// shape (coordinate clicks vs. typed text vs. key presses) varies by action.
function formatChromeComputerAction(record: Record<string, unknown>): string {
  const action = String(record.action ?? record.type ?? 'acting on page').replace(/_/g, ' ')
  if (typeof record.text === 'string' && record.text) return `chrome: ${action} "${record.text}"`
  if (Array.isArray(record.coordinate)) return `chrome: ${action} at ${record.coordinate.join(',')}`
  return `chrome: ${action}`
}

export function formatActivity(toolName: string, input: unknown): string {
  const record = (input ?? {}) as Record<string, unknown>
  switch (toolName) {
    case 'Bash':
      return `$ ${String(record.command ?? '')}`
    case 'Read':
      return `read ${shortenPath(record.file_path)}`
    case 'Write':
      return `write ${shortenPath(record.file_path)}`
    case 'Edit':
      return `edit ${shortenPath(record.file_path)}`
    case 'Glob':
      return `find files: ${String(record.pattern ?? '')}`
    case 'Grep':
      return `search text: ${String(record.pattern ?? '')}`
    case 'WebSearch':
      return `web search: ${String(record.query ?? '')}`
    case 'WebFetch':
      return `fetch: ${String(record.url ?? '')}`
    case 'ToolSearch':
      return `looking for the right tool: ${String(record.query ?? '')}`
    case 'mcp__claude-in-chrome__navigate':
      return `chrome: opening ${String(record.url ?? record.href ?? 'page')}`
    case 'mcp__claude-in-chrome__computer':
      return formatChromeComputerAction(record)
    case 'mcp__claude-in-chrome__get_page_text':
      return 'chrome: reading the page'
    case 'mcp__claude-in-chrome__tabs_context_mcp':
      return 'chrome: checking open tabs'
    case 'mcp__claude-in-chrome__find':
      return `chrome: finding "${String(record.query ?? record.text ?? '')}" on page`
    case 'mcp__jarvis-integrations__gmail_search':
      return `gmail: searching "${String(record.query ?? '')}"`
    case 'mcp__jarvis-integrations__gmail_prepare_send':
      return `gmail: preparing to send to ${String(record.to ?? '')}`
    case 'mcp__jarvis-integrations__gmail_send_confirmed':
      return 'gmail: sending confirmed message'
    case 'mcp__jarvis-integrations__google_calendar_list_events':
      return 'calendar: checking your schedule'
    case 'mcp__jarvis-integrations__google_calendar_prepare_event':
      return `calendar: preparing event "${String(record.title ?? record.summary ?? '')}"`
    case 'mcp__jarvis-integrations__google_calendar_confirm_event':
      return 'calendar: creating confirmed event'
    case 'mcp__jarvis-integrations__outlook_search':
      return `outlook: searching "${String(record.search ?? record.filter ?? '')}"`
    case 'mcp__jarvis-integrations__outlook_prepare_send':
      return `outlook: preparing to send to ${String(record.to ?? '')}`
    case 'mcp__jarvis-integrations__outlook_send_confirmed':
      return 'outlook: sending confirmed message'
    case 'mcp__jarvis-integrations__outlook_calendar_list_events':
      return 'calendar: checking your Outlook schedule'
    case 'mcp__jarvis-integrations__outlook_calendar_prepare_event':
      return `calendar: preparing event "${String(record.title ?? '')}"`
    case 'mcp__jarvis-integrations__outlook_calendar_confirm_event':
      return 'calendar: creating confirmed Outlook event'
    case 'mcp__jarvis-integrations__github_list_notifications':
      return 'github: checking notifications'
    case 'mcp__jarvis-integrations__github_search':
      return `github: searching "${String(record.query ?? '')}"`
    case 'mcp__jarvis-integrations__github_get_item':
      return `github: reading ${String(record.owner ?? '')}/${String(record.repo ?? '')}#${String(record.number ?? '')}`
    case 'mcp__jarvis-integrations__github_prepare_comment':
      return `github: preparing comment on #${String(record.number ?? '')}`
    case 'mcp__jarvis-integrations__github_comment_confirmed':
      return 'github: posting confirmed comment'
    case 'mcp__jarvis-integrations__desktop_list_windows':
      return 'desktop: listing open windows'
    case 'mcp__jarvis-integrations__desktop_activate_window':
      return `desktop: bringing "${String(record.titleSubstring ?? '')}" to the front`
    case 'mcp__jarvis-integrations__desktop_read_ui_tree':
      return `desktop: reading controls in "${String(record.titleSubstring ?? '')}"`
    case 'mcp__jarvis-integrations__desktop_invoke_control':
      return `desktop: clicking "${String(record.automationIdOrName ?? '')}"`
    case 'mcp__jarvis-integrations__desktop_set_control_text':
      return `desktop: typing into "${String(record.automationIdOrName ?? '')}"`
    case 'mcp__jarvis-integrations__desktop_read_control_text':
      return `desktop: reading "${String(record.automationIdOrName ?? '')}"`
    case 'mcp__jarvis-integrations__desktop_screenshot':
      return 'desktop: taking a screenshot'
    case 'mcp__jarvis-integrations__desktop_prepare_click_at':
      return `desktop: preparing click at ${String(record.x ?? '')},${String(record.y ?? '')}`
    case 'mcp__jarvis-integrations__desktop_click_at_confirmed':
      return 'desktop: performing confirmed click'
    case 'mcp__jarvis-integrations__desktop_prepare_type_text':
      return 'desktop: preparing keystrokes'
    case 'mcp__jarvis-integrations__desktop_type_text_confirmed':
      return 'desktop: sending confirmed keystrokes'
    case 'mcp__jarvis-integrations__cursor_open':
      return `cursor: opening ${shortenPath(record.path)}`
    case 'mcp__jarvis-integrations__cursor_open_diff':
      return `cursor: opening diff ${shortenPath(record.pathA)} vs ${shortenPath(record.pathB)}`
    case 'mcp__jarvis-integrations__word_open':
      return `word: opening ${shortenPath(record.path)}`
    case 'mcp__jarvis-integrations__word_create':
      return 'word: creating a new document'
    case 'mcp__jarvis-integrations__word_read_text':
      return 'word: reading document text'
    case 'mcp__jarvis-integrations__word_prepare_edit':
      return `word: preparing to ${String(record.action ?? 'edit')} text`
    case 'mcp__jarvis-integrations__word_edit_confirmed':
      return 'word: applying confirmed edit'
    case 'mcp__jarvis-integrations__word_prepare_save':
      return 'word: preparing to save'
    case 'mcp__jarvis-integrations__word_save_confirmed':
      return 'word: saving confirmed document'
    default: {
      // Generic fallback for any other MCP tool (chrome or otherwise) so new
      // ones never just show a raw mcp__server__action identifier.
      if (toolName.startsWith('mcp__')) {
        const [, server, ...rest] = toolName.split('__')
        const action = rest.join('_').replace(/_/g, ' ') || 'working'
        return `${server}: ${action}`
      }
      return toolName
    }
  }
}

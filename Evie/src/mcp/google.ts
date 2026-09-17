import { readFileSync } from 'node:fs'
import { google } from 'googleapis'
import { GOOGLE_CREDENTIALS_PATH } from './paths.js'
import { stageDraft, takeDraft } from './drafts.js'

interface GoogleCredentialsFile {
  client_id: string
  client_secret: string
  tokens: {
    access_token?: string
    refresh_token?: string
    scope?: string
    token_type?: string
    expiry_date?: number
  }
}

function loadOAuthClient(): InstanceType<typeof google.auth.OAuth2> {
  const raw: GoogleCredentialsFile = JSON.parse(readFileSync(GOOGLE_CREDENTIALS_PATH, 'utf-8'))
  const client = new google.auth.OAuth2(raw.client_id, raw.client_secret, 'http://localhost')
  client.setCredentials(raw.tokens)
  return client
}

export interface GmailMessageSummary {
  id: string
  from: string
  subject: string
  snippet: string
  date: string
  unread: boolean
}

// query uses Gmail's normal search syntax, e.g. "newer_than:1d", "is:unread from:boss@work.com"
export async function searchGmail(query: string, maxResults = 20): Promise<GmailMessageSummary[]> {
  const auth = loadOAuthClient()
  const gmail = google.gmail({ version: 'v1', auth })

  const listRes = await gmail.users.messages.list({ userId: 'me', q: query, maxResults })
  const messages = listRes.data.messages ?? []

  return Promise.all(
    messages.map(async (m) => {
      const msg = await gmail.users.messages.get({
        userId: 'me',
        id: m.id!,
        format: 'metadata',
        metadataHeaders: ['From', 'Subject', 'Date']
      })
      const headers = msg.data.payload?.headers ?? []
      const getHeader = (name: string): string => headers.find((h) => h.name === name)?.value ?? ''

      return {
        id: m.id!,
        from: getHeader('From'),
        subject: getHeader('Subject'),
        snippet: msg.data.snippet ?? '',
        date: getHeader('Date'),
        unread: (msg.data.labelIds ?? []).includes('UNREAD')
      }
    })
  )
}

export interface GmailDraft {
  to: string
  subject: string
  body: string
}

// Stages the draft and hands back only its id — the matching confirm step
// re-sends exactly this staged content, never anything supplied fresh at
// confirm time, so what's actually sent can't drift from what was read back
// to the user before they approved it.
export function prepareGmailSend(draft: GmailDraft): { draftId: string; draft: GmailDraft } {
  const draftId = stageDraft<GmailDraft>(draft)
  return { draftId, draft }
}

function buildRawMessage({ to, subject, body }: GmailDraft): string {
  const message = [`To: ${to}`, `Subject: ${subject}`, 'Content-Type: text/plain; charset=utf-8', '', body].join(
    '\r\n'
  )
  return Buffer.from(message).toString('base64url')
}

export async function confirmGmailSend(draftId: string): Promise<GmailDraft> {
  const draft = takeDraft<GmailDraft>(draftId)
  if (!draft) {
    throw new Error('No pending draft found for that id — it may have already been sent or expired.')
  }

  const auth = loadOAuthClient()
  const gmail = google.gmail({ version: 'v1', auth })
  await gmail.users.messages.send({
    userId: 'me',
    requestBody: { raw: buildRawMessage(draft) }
  })

  return draft
}

export interface CalendarEventSummary {
  id: string
  title: string
  start: string
  end: string
  location: string
}

// timeMin/timeMax are ISO 8601 strings — leave the date math to the caller
// (Claude), which is already good at it, rather than trying to parse fuzzy
// phrases like "today" or "this week" here.
export async function listGoogleCalendarEvents(
  timeMin: string,
  timeMax: string,
  maxResults = 20
): Promise<CalendarEventSummary[]> {
  const auth = loadOAuthClient()
  const calendar = google.calendar({ version: 'v3', auth })

  const res = await calendar.events.list({
    calendarId: 'primary',
    timeMin,
    timeMax,
    maxResults,
    singleEvents: true,
    orderBy: 'startTime'
  })

  return (res.data.items ?? []).map((event) => ({
    id: event.id ?? '',
    title: event.summary ?? '(no title)',
    start: event.start?.dateTime ?? event.start?.date ?? '',
    end: event.end?.dateTime ?? event.end?.date ?? '',
    location: event.location ?? ''
  }))
}

export interface CalendarEventDraft {
  title: string
  startDateTime: string // ISO 8601, e.g. "2026-08-05T14:00:00-04:00"
  endDateTime: string
  description?: string
  location?: string
}

export function prepareGoogleCalendarEvent(
  draft: CalendarEventDraft
): { draftId: string; draft: CalendarEventDraft } {
  const draftId = stageDraft<CalendarEventDraft>(draft)
  return { draftId, draft }
}

export async function confirmGoogleCalendarEvent(draftId: string): Promise<CalendarEventDraft> {
  const draft = takeDraft<CalendarEventDraft>(draftId)
  if (!draft) {
    throw new Error('No pending event draft found for that id — it may have already been created or expired.')
  }

  const auth = loadOAuthClient()
  const calendar = google.calendar({ version: 'v3', auth })
  await calendar.events.insert({
    calendarId: 'primary',
    requestBody: {
      summary: draft.title,
      description: draft.description,
      location: draft.location,
      start: { dateTime: draft.startDateTime },
      end: { dateTime: draft.endDateTime }
    }
  })

  return draft
}

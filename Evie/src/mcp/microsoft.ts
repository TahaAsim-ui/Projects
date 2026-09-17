import { readFileSync, writeFileSync } from 'node:fs'
import { PublicClientApplication, type Configuration } from '@azure/msal-node'
import { MICROSOFT_CLIENT_CONFIG_PATH, MICROSOFT_CACHE_PATH } from './paths.js'
import { stageDraft, takeDraft } from './drafts.js'

// Personal Microsoft accounts (outlook.com/hotmail) by default — if you
// registered the Azure app to also allow work/school accounts, change this
// to 'https://login.microsoftonline.com/common' (must match the setup script).
const AUTHORITY = 'https://login.microsoftonline.com/consumers'
const SCOPES = ['Mail.Read', 'Mail.Send', 'Calendars.ReadWrite']
const GRAPH_BASE = 'https://graph.microsoft.com/v1.0'

function loadCacheString(): string | undefined {
  try {
    return readFileSync(MICROSOFT_CACHE_PATH, 'utf-8')
  } catch {
    return undefined
  }
}

function createClient(): PublicClientApplication {
  const { client_id } = JSON.parse(readFileSync(MICROSOFT_CLIENT_CONFIG_PATH, 'utf-8'))

  const config: Configuration = {
    auth: { clientId: client_id, authority: AUTHORITY },
    cache: {
      cachePlugin: {
        beforeCacheAccess: async (context) => {
          const data = loadCacheString()
          if (data) context.cache.deserialize(data)
        },
        afterCacheAccess: async (context) => {
          if (context.hasChanged) writeFileSync(MICROSOFT_CACHE_PATH, context.cache.serialize())
        }
      }
    }
  }

  return new PublicClientApplication(config)
}

async function getAccessToken(): Promise<string> {
  const pca = createClient()
  const accounts = await pca.getTokenCache().getAllAccounts()
  const account = accounts[0]
  if (!account) {
    throw new Error('No Microsoft account signed in — run scripts/setup-outlook-auth.mjs first.')
  }
  const result = await pca.acquireTokenSilent({ account, scopes: SCOPES })
  return result.accessToken
}

async function graphFetch(path: string, init: RequestInit = {}): Promise<any> {
  const token = await getAccessToken()
  const res = await fetch(`${GRAPH_BASE}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      ...(init.headers as Record<string, string> | undefined)
    }
  })
  if (!res.ok) {
    throw new Error(`Graph API error ${res.status}: ${await res.text()}`)
  }
  // sendMail/create-event style endpoints return 202/204 with no body.
  if (res.status === 202 || res.status === 204) return undefined
  return res.json()
}

export interface OutlookMessageSummary {
  id: string
  from: string
  subject: string
  preview: string
  received: string
  unread: boolean
}

export interface OutlookSearchOptions {
  // OData $filter expression, e.g. "receivedDateTime ge 2026-08-03T00:00:00Z"
  // for "emails in the last 24 hours". Mutually exclusive with `search`.
  filter?: string
  // Free-text search across subject/body/sender. Mutually exclusive with `filter`.
  search?: string
  maxResults?: number
}

export async function searchOutlookMail(options: OutlookSearchOptions): Promise<OutlookMessageSummary[]> {
  const { filter, search, maxResults = 20 } = options
  const params = new URLSearchParams({ $top: String(maxResults) })
  const headers: Record<string, string> = {}

  if (search) {
    params.set('$search', `"${search}"`)
    headers.ConsistencyLevel = 'eventual'
  } else {
    params.set('$orderby', 'receivedDateTime desc')
    if (filter) params.set('$filter', filter)
  }

  const data = await graphFetch(`/me/messages?${params.toString()}`, { headers })

  return (data.value ?? []).map((m: Record<string, any>) => ({
    id: m.id,
    from: m.from?.emailAddress?.address ?? '',
    subject: m.subject ?? '',
    preview: m.bodyPreview ?? '',
    received: m.receivedDateTime ?? '',
    unread: m.isRead === false
  }))
}

export interface OutlookDraft {
  to: string
  subject: string
  body: string
}

export function prepareOutlookSend(draft: OutlookDraft): { draftId: string; draft: OutlookDraft } {
  const draftId = stageDraft<OutlookDraft>(draft)
  return { draftId, draft }
}

export async function confirmOutlookSend(draftId: string): Promise<OutlookDraft> {
  const draft = takeDraft<OutlookDraft>(draftId)
  if (!draft) {
    throw new Error('No pending draft found for that id — it may have already been sent or expired.')
  }

  await graphFetch('/me/sendMail', {
    method: 'POST',
    body: JSON.stringify({
      message: {
        subject: draft.subject,
        body: { contentType: 'Text', content: draft.body },
        toRecipients: [{ emailAddress: { address: draft.to } }]
      }
    })
  })

  return draft
}

export interface OutlookCalendarEventSummary {
  id: string
  title: string
  start: string
  end: string
  location: string
}

export async function listOutlookCalendarEvents(
  startDateTime: string,
  endDateTime: string,
  maxResults = 20
): Promise<OutlookCalendarEventSummary[]> {
  const params = new URLSearchParams({
    startDateTime,
    endDateTime,
    $top: String(maxResults),
    $orderby: 'start/dateTime'
  })

  const data = await graphFetch(`/me/calendarView?${params.toString()}`)

  return (data.value ?? []).map((e: Record<string, any>) => ({
    id: e.id,
    title: e.subject ?? '(no title)',
    start: e.start?.dateTime ?? '',
    end: e.end?.dateTime ?? '',
    location: e.location?.displayName ?? ''
  }))
}

export interface OutlookEventDraft {
  title: string
  startDateTime: string // ISO 8601, no offset — paired with an explicit IANA timeZone below
  endDateTime: string
  timeZone?: string // IANA zone, e.g. "America/New_York"; defaults to UTC
  description?: string
  location?: string
}

export function prepareOutlookCalendarEvent(
  draft: OutlookEventDraft
): { draftId: string; draft: OutlookEventDraft } {
  const draftId = stageDraft<OutlookEventDraft>(draft)
  return { draftId, draft }
}

export async function confirmOutlookCalendarEvent(draftId: string): Promise<OutlookEventDraft> {
  const draft = takeDraft<OutlookEventDraft>(draftId)
  if (!draft) {
    throw new Error('No pending event draft found for that id — it may have already been created or expired.')
  }

  const timeZone = draft.timeZone ?? 'UTC'
  await graphFetch('/me/events', {
    method: 'POST',
    body: JSON.stringify({
      subject: draft.title,
      body: draft.description ? { contentType: 'Text', content: draft.description } : undefined,
      location: draft.location ? { displayName: draft.location } : undefined,
      start: { dateTime: draft.startDateTime, timeZone },
      end: { dateTime: draft.endDateTime, timeZone }
    })
  })

  return draft
}

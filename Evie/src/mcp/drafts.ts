import { randomUUID } from 'node:crypto'

// Shared staging area for every "prepare then confirm" write action (send an
// email, create an event). A *_prepare_* tool stages a draft here and hands
// the caller only its id; the matching *_confirmed tool can only act on a
// staged draft by id — it never re-accepts the draft's content — so what
// actually gets sent/created can never differ from what was read back to
// the user before they confirmed. Drafts expire after a while so a
// confirm call can't fire off something staged in a long-abandoned turn.

const DRAFT_TTL_MS = 15 * 60 * 1000

interface StagedDraft<T> {
  payload: T
  createdAt: number
}

const drafts = new Map<string, StagedDraft<unknown>>()

function sweepExpired(): void {
  const now = Date.now()
  for (const [id, draft] of drafts) {
    if (now - draft.createdAt > DRAFT_TTL_MS) drafts.delete(id)
  }
}

export function stageDraft<T>(payload: T): string {
  sweepExpired()
  const id = randomUUID()
  drafts.set(id, { payload, createdAt: Date.now() })
  return id
}

export function takeDraft<T>(id: string): T | undefined {
  sweepExpired()
  const draft = drafts.get(id) as StagedDraft<T> | undefined
  if (!draft) return undefined
  drafts.delete(id)
  return draft.payload
}

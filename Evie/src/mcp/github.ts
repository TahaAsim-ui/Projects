import { readFileSync } from 'node:fs'
import { GITHUB_CREDENTIALS_PATH } from './paths.js'
import { stageDraft, takeDraft } from './drafts.js'

const GITHUB_API = 'https://api.github.com'

function loadToken(): string {
  const raw = JSON.parse(readFileSync(GITHUB_CREDENTIALS_PATH, 'utf-8')) as { token: string }
  return raw.token
}

async function githubFetch(path: string, init: RequestInit = {}): Promise<any> {
  const token = loadToken()
  const res = await fetch(`${GITHUB_API}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      ...(init.headers as Record<string, string> | undefined)
    }
  })
  if (!res.ok) {
    throw new Error(`GitHub API error ${res.status}: ${await res.text()}`)
  }
  if (res.status === 204) return undefined
  return res.json()
}

export interface GitHubNotification {
  id: string
  repo: string
  title: string
  reason: string
  type: string
  updatedAt: string
  url: string
}

// The notifications API only ever returns the subject's API url (e.g.
// https://api.github.com/repos/o/r/issues/12) — convert to the browsable page.
function subjectUrlToHtmlUrl(apiUrl: string | undefined, repoHtmlUrl: string): string {
  if (!apiUrl) return repoHtmlUrl
  const match = apiUrl.match(/\/(issues|pulls)\/(\d+)$/)
  if (!match) return repoHtmlUrl
  const kind = match[1] === 'pulls' ? 'pull' : 'issues'
  return `${repoHtmlUrl}/${kind}/${match[2]}`
}

export async function listGitHubNotifications(all = false, maxResults = 20): Promise<GitHubNotification[]> {
  const params = new URLSearchParams({ all: String(all), per_page: String(maxResults) })
  const data = (await githubFetch(`/notifications?${params.toString()}`)) as any[]
  return data.map((n) => ({
    id: n.id,
    repo: n.repository?.full_name ?? '',
    title: n.subject?.title ?? '',
    reason: n.reason,
    type: n.subject?.type ?? '',
    updatedAt: n.updated_at,
    url: subjectUrlToHtmlUrl(n.subject?.url, n.repository?.html_url ?? '')
  }))
}

export interface GitHubSearchResult {
  number: number
  repo: string
  title: string
  state: string
  isPullRequest: boolean
  author: string
  url: string
  updatedAt: string
  labels: string[]
}

// query uses GitHub's search syntax, e.g. "is:pr is:open review-requested:@me",
// "is:issue is:open assignee:@me", "repo:owner/name is:open" — "@me" resolves
// to whichever account the token belongs to.
export async function searchGitHub(query: string, maxResults = 20): Promise<GitHubSearchResult[]> {
  const params = new URLSearchParams({ q: query, per_page: String(maxResults) })
  const data = await githubFetch(`/search/issues?${params.toString()}`)
  return (data.items as any[]).map((item) => {
    const repoMatch = (item.repository_url as string).match(/repos\/(.+)$/)
    return {
      number: item.number,
      repo: repoMatch?.[1] ?? '',
      title: item.title,
      state: item.state,
      isPullRequest: Boolean(item.pull_request),
      author: item.user?.login ?? '',
      url: item.html_url,
      updatedAt: item.updated_at,
      labels: ((item.labels as any[]) ?? []).map((l) => (typeof l === 'string' ? l : l.name))
    }
  })
}

export interface GitHubComment {
  author: string
  body: string
  createdAt: string
}

export interface GitHubItemDetail {
  number: number
  repo: string
  title: string
  body: string
  state: string
  author: string
  isPullRequest: boolean
  labels: string[]
  comments: GitHubComment[]
  url: string
  // PR-only fields
  mergeable?: boolean | null
  merged?: boolean
  reviews?: Array<{ author: string; state: string; body: string }>
}

export async function getGitHubItem(owner: string, repo: string, number: number): Promise<GitHubItemDetail> {
  const issue = await githubFetch(`/repos/${owner}/${repo}/issues/${number}`)
  const commentsData = (await githubFetch(`/repos/${owner}/${repo}/issues/${number}/comments`)) as any[]
  const comments: GitHubComment[] = commentsData.map((c) => ({
    author: c.user?.login ?? '',
    body: c.body ?? '',
    createdAt: c.created_at
  }))

  const detail: GitHubItemDetail = {
    number: issue.number,
    repo: `${owner}/${repo}`,
    title: issue.title,
    body: issue.body ?? '',
    state: issue.state,
    author: issue.user?.login ?? '',
    isPullRequest: Boolean(issue.pull_request),
    labels: ((issue.labels as any[]) ?? []).map((l) => (typeof l === 'string' ? l : l.name)),
    comments,
    url: issue.html_url
  }

  if (detail.isPullRequest) {
    const pr = await githubFetch(`/repos/${owner}/${repo}/pulls/${number}`)
    detail.mergeable = pr.mergeable
    detail.merged = pr.merged

    const reviewsData = (await githubFetch(`/repos/${owner}/${repo}/pulls/${number}/reviews`)) as any[]
    detail.reviews = reviewsData.map((r) => ({
      author: r.user?.login ?? '',
      state: r.state,
      body: r.body ?? ''
    }))
  }

  return detail
}

export interface GitHubCommentDraft {
  owner: string
  repo: string
  number: number
  body: string
}

// Stages the comment and hands back only its id — the matching confirm step
// posts exactly this staged content, never anything supplied fresh at
// confirm time, so what's actually posted can't drift from what was read
// back to the user before they approved it.
export function prepareGitHubComment(draft: GitHubCommentDraft): { draftId: string; draft: GitHubCommentDraft } {
  const draftId = stageDraft<GitHubCommentDraft>(draft)
  return { draftId, draft }
}

export async function confirmGitHubComment(draftId: string): Promise<GitHubCommentDraft> {
  const draft = takeDraft<GitHubCommentDraft>(draftId)
  if (!draft) {
    throw new Error('No pending comment draft found for that id — it may have already been posted or expired.')
  }

  await githubFetch(`/repos/${draft.owner}/${draft.repo}/issues/${draft.number}/comments`, {
    method: 'POST',
    body: JSON.stringify({ body: draft.body })
  })

  return draft
}

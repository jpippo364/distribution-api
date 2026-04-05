/**
 * GitHub webhook utilities: signature verification, repo brief fetching, dedup cache.
 */

import * as crypto from 'node:crypto'
import type { ProjectBrief } from './types.js'

// ─── Signature Verification ───────────────────────────────────────────────────

/**
 * Verify a GitHub webhook signature using crypto.timingSafeEqual.
 * Per project decision: timing-safe HMAC comparison (prevents enumeration attacks).
 */
export function verifyGitHubSignature(
  payload: string,
  signatureHeader: string,
  secret: string
): boolean {
  if (!signatureHeader || !signatureHeader.startsWith('sha256=')) {
    return false
  }

  const sig = signatureHeader.slice('sha256='.length)
  const hmac = crypto.createHmac('sha256', secret)
  hmac.update(payload)
  const digest = hmac.digest('hex')

  try {
    return crypto.timingSafeEqual(Buffer.from(sig, 'hex'), Buffer.from(digest, 'hex'))
  } catch {
    // Buffer lengths differ — signature is malformed
    return false
  }
}

// ─── Repo Brief Fetching ──────────────────────────────────────────────────────

function buildGitHubHeaders(token?: string): Record<string, string> {
  const headers: Record<string, string> = {
    'User-Agent': 'distribution-api',
    Accept: 'application/vnd.github+json',
  }
  if (token) {
    headers['Authorization'] = `Bearer ${token}`
  }
  return headers
}

/**
 * Fetch a ProjectBrief for a GitHub repo by its full name (e.g. "octocat/hello-world").
 * Fetches repo metadata, README, and package.json to build the brief.
 */
export async function fetchRepoBrief(
  repoFullName: string,
  token?: string
): Promise<ProjectBrief> {
  const headers = buildGitHubHeaders(token)
  const rawHeaders = { ...headers, Accept: 'application/vnd.github.raw+json' }

  // Fetch repo metadata
  const repoRes = await fetch(`https://api.github.com/repos/${repoFullName}`, { headers })
  if (!repoRes.ok) {
    throw new Error(`GitHub API error fetching repo: ${repoRes.status} ${repoRes.statusText}`)
  }
  const repo = (await repoRes.json()) as {
    name: string
    description?: string
    topics?: string[]
    homepage?: string
  }

  // Fetch README (best-effort — 404 is normal for repos without one)
  let readme = ''
  try {
    const readmeRes = await fetch(`https://api.github.com/repos/${repoFullName}/readme`, {
      headers: rawHeaders,
    })
    if (readmeRes.ok) {
      readme = await readmeRes.text()
    }
  } catch {
    // README not available — continue without it
  }

  // Fetch package.json (best-effort)
  let packageJson: { keywords?: string[] } | null = null
  try {
    const pkgRes = await fetch(
      `https://api.github.com/repos/${repoFullName}/contents/package.json`,
      { headers: rawHeaders }
    )
    if (pkgRes.ok) {
      const pkgText = await pkgRes.text()
      packageJson = JSON.parse(pkgText) as { keywords?: string[] }
    }
  } catch {
    // No package.json — continue without it
  }

  // Build description: repo description + first 500 chars of README + package keywords
  const parts: string[] = []
  if (repo.description) parts.push(repo.description)
  if (readme) parts.push(readme.slice(0, 500))
  if (packageJson?.keywords && packageJson.keywords.length > 0) {
    parts.push(`Keywords: ${packageJson.keywords.join(', ')}`)
  }
  const description = parts.join(' ').trim() || repo.name

  // Audience: extract from README if possible, otherwise derive from topics
  let audience = 'developers'
  const readmeLower = readme.toLowerCase()
  if (readmeLower.includes('for teams')) {
    audience = 'teams'
  } else if (readmeLower.includes('for developers')) {
    audience = 'developers'
  } else if (readmeLower.includes('for businesses') || readmeLower.includes('for companies')) {
    audience = 'businesses'
  } else if (readmeLower.includes('for startups')) {
    audience = 'startups'
  }

  // Append topics to audience for more context
  if (repo.topics && repo.topics.length > 0) {
    audience = `${audience} (${repo.topics.join(', ')})`
  }

  return {
    name: repo.name,
    description,
    audience,
    channels: 'github',
    stage: 'new',
  }
}

// ─── Dedup Cache ──────────────────────────────────────────────────────────────

const ONE_HOUR_MS = 60 * 60 * 1000
const dedupCache = new Map<string, number>()

function purgeStaleEntries(): void {
  const now = Date.now()
  for (const [key, timestamp] of dedupCache.entries()) {
    if (now - timestamp > ONE_HOUR_MS) {
      dedupCache.delete(key)
    }
  }
}

/**
 * Returns true if this event key was already processed within the last hour.
 * Also purges stale entries on each call.
 */
export function isDuplicate(key: string): boolean {
  purgeStaleEntries()
  const timestamp = dedupCache.get(key)
  if (timestamp === undefined) return false
  return Date.now() - timestamp <= ONE_HOUR_MS
}

/**
 * Mark an event key as processed with the current timestamp.
 */
export function markProcessed(key: string): void {
  dedupCache.set(key, Date.now())
}

// ─── Watched Projects ─────────────────────────────────────────────────────────

/**
 * Read watched projects from WATCHED_PROJECTS env var (JSON array of ProjectBrief).
 * Returns empty array if missing or unparseable.
 */
export function getWatchedProjects(): ProjectBrief[] {
  const raw = process.env.WATCHED_PROJECTS
  if (!raw) {
    console.warn('[github-webhook] WATCHED_PROJECTS env var not set — no projects to match against')
    return []
  }
  try {
    const parsed = JSON.parse(raw) as ProjectBrief[]
    if (!Array.isArray(parsed)) {
      console.warn('[github-webhook] WATCHED_PROJECTS is not a JSON array')
      return []
    }
    return parsed
  } catch (err) {
    console.warn('[github-webhook] Failed to parse WATCHED_PROJECTS:', err)
    return []
  }
}

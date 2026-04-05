import { NextRequest, NextResponse } from 'next/server'
import {
  verifyGitHubSignature,
  fetchRepoBrief,
  isDuplicate,
  markProcessed,
  getWatchedProjects,
} from '@/lib/github-webhook'
import { scoreCoalition } from '@/lib/scoring'
import { sendTelegramMessage } from '@/lib/telegram'
import type { ScoredOpportunity } from '@/lib/types'

const OPPORTUNITY_LABELS: Record<string, string> = {
  audience_overlap: 'Audience Overlap',
  toolchain_complementarity: 'Tool Chain Complementarity',
  content_swap: 'Content Swap',
  funnel_handoff: 'Funnel Handoff',
  shared_credibility: 'Shared Credibility',
  co_launch: 'Co-Launch',
}

interface PairingResult {
  watchedProject: string
  viableOpportunities: number
  topOpportunityType: string
  topImpactScore: number
  messageSent: boolean
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  // 1. Read raw body as text (needed for signature verification)
  const rawBody = await request.text()

  // 2. Read required headers
  const signatureHeader = request.headers.get('x-hub-signature-256') ?? ''
  const eventType = request.headers.get('x-github-event') ?? ''

  // 3. Check webhook secret is configured
  const secret = process.env.GITHUB_WEBHOOK_SECRET
  if (!secret) {
    console.error('[webhook/github] GITHUB_WEBHOOK_SECRET not configured')
    return NextResponse.json({ error: 'Webhook secret not configured' }, { status: 500 })
  }

  // 4. Verify signature
  if (!verifyGitHubSignature(rawBody, signatureHeader, secret)) {
    return NextResponse.json({ error: 'Invalid webhook signature' }, { status: 400 })
  }

  // 5-15. Process event (wrapped in try/catch)
  try {
    const body = JSON.parse(rawBody) as Record<string, unknown>

    // 6. Extract event info and build dedup key
    let repoFullName: string
    let dedupKey: string

    if (eventType === 'push') {
      repoFullName = (body.repository as { full_name: string }).full_name
      const after = (body.after as string) ?? 'unknown'
      dedupKey = `push:${repoFullName}:${after}`
    } else if (eventType === 'release') {
      repoFullName = (body.repository as { full_name: string }).full_name
      const tagName = ((body.release as { tag_name: string }) ?? {}).tag_name ?? 'unknown'
      dedupKey = `release:${repoFullName}:${tagName}`
    } else if (eventType === 'repository' && (body.action as string) === 'publicized') {
      repoFullName = (body.repository as { full_name: string }).full_name
      dedupKey = `repository:${repoFullName}:publicized`
    } else {
      return NextResponse.json(
        { skipped: true, reason: 'Event type not handled' },
        { status: 200 }
      )
    }

    // 7. Dedup check
    if (isDuplicate(dedupKey)) {
      return NextResponse.json({ skipped: true, reason: 'Already processed' }, { status: 200 })
    }

    // 8. Mark as processed immediately (before async work — prevents parallel duplicates)
    markProcessed(dedupKey)

    // 9. Get watched projects
    const watchedProjects = getWatchedProjects()
    if (watchedProjects.length === 0) {
      return NextResponse.json(
        { skipped: true, reason: 'No watched projects configured' },
        { status: 200 }
      )
    }

    // 10. Fetch repo brief for the triggering repo
    const newProject = await fetchRepoBrief(repoFullName, process.env.GITHUB_TOKEN ?? undefined)

    // 11. Score against every watched project, collect viable opportunities
    let totalViableCount = 0
    const pairingResults: PairingResult[] = []

    for (const watchedProject of watchedProjects) {
      const { opportunities } = await scoreCoalition(newProject, watchedProject)
      const viable = opportunities.filter((o: ScoredOpportunity) => o.impactScore >= 4)

      if (viable.length === 0) {
        pairingResults.push({
          watchedProject: watchedProject.name,
          viableOpportunities: 0,
          topOpportunityType: '',
          topImpactScore: 0,
          messageSent: false,
        })
        continue
      }

      totalViableCount += viable.length

      // Top viable opportunity (highest impactScore — opportunities are already sorted desc)
      const top = viable[0]
      const typeLabel = OPPORTUNITY_LABELS[top.type] ?? top.type

      // 13. Format Telegram message
      const message = [
        `<b>New cross-pollination opportunity</b>`,
        `${newProject.name} x ${watchedProject.name}`,
        `Top play: ${typeLabel} (${top.impactScore}/10)`,
        `Start here: ${top.startHere}`,
        `https://github.com/${repoFullName}`,
      ].join('\n')

      // 14. Send Telegram notification
      const messageSent = await sendTelegramMessage(message)

      pairingResults.push({
        watchedProject: watchedProject.name,
        viableOpportunities: viable.length,
        topOpportunityType: top.type,
        topImpactScore: top.impactScore,
        messageSent,
      })
    }

    // 12. No viable opportunities across any pairing
    if (totalViableCount === 0) {
      return new NextResponse(null, { status: 204 })
    }

    // 15. Return summary
    return NextResponse.json(
      { opportunities: totalViableCount, pairings: pairingResults },
      { status: 200 }
    )
  } catch (err) {
    console.error('[webhook/github] Error processing event:', err)
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}

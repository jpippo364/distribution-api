import { NextRequest, NextResponse } from 'next/server'
import { extractIp, checkRateLimit } from '@/lib/rate-limit'
import { scoreCoalition } from '@/lib/scoring'
import { getModuleFiles } from '@/lib/modules'
import type { CoalitionRequest, CoalitionResponse, ApiResponse } from '@/lib/types'

export async function POST(request: NextRequest): Promise<NextResponse> {
  // Rate limiting
  const ip = extractIp(request)
  const rateLimit = checkRateLimit(ip)

  const rateLimitHeaders = {
    'X-RateLimit-Remaining': String(rateLimit.remaining),
    'X-RateLimit-Reset': String(Math.floor(rateLimit.resetAt / 1000)),
  }

  if (!rateLimit.allowed) {
    const body: ApiResponse<never> = {
      success: false,
      error: 'Rate limit exceeded. Maximum 5 requests per 24 hours.',
    }
    return NextResponse.json(body, {
      status: 429,
      headers: { ...rateLimitHeaders, 'Retry-After': String(Math.ceil((rateLimit.resetAt - Date.now()) / 1000)) },
    })
  }

  // Parse and validate body
  let input: CoalitionRequest
  try {
    input = (await request.json()) as CoalitionRequest
  } catch {
    const body: ApiResponse<never> = { success: false, error: 'Invalid JSON body' }
    return NextResponse.json(body, { status: 400, headers: rateLimitHeaders })
  }

  if (!input.projectA || !input.projectB) {
    const body: ApiResponse<never> = {
      success: false,
      error: 'Both projectA and projectB are required',
    }
    return NextResponse.json(body, { status: 400, headers: rateLimitHeaders })
  }

  const requiredFields: (keyof typeof input.projectA)[] = ['name', 'description', 'audience']
  const missingA = requiredFields.filter((k) => !input.projectA[k])
  const missingB = requiredFields.filter((k) => !input.projectB[k])

  if (missingA.length > 0 || missingB.length > 0) {
    const errors: string[] = []
    if (missingA.length > 0) errors.push(`projectA missing: ${missingA.join(', ')}`)
    if (missingB.length > 0) errors.push(`projectB missing: ${missingB.join(', ')}`)
    const body: ApiResponse<never> = { success: false, error: errors.join('; ') }
    return NextResponse.json(body, { status: 400, headers: rateLimitHeaders })
  }

  // Score coalition
  try {
    const { opportunities, topPlays, headline } = await scoreCoalition(input.projectA, input.projectB)

    // Always return coalition module files
    const coalitionFiles = getModuleFiles('08-coalition-distribution')
    const moduleFiles: Record<string, Record<string, string>> = {}
    if (coalitionFiles) {
      moduleFiles['08-coalition-distribution'] = coalitionFiles
    }

    const result: CoalitionResponse = { opportunities, topPlays, headline, moduleFiles }
    const body: ApiResponse<CoalitionResponse> = { success: true, result }

    return NextResponse.json(body, {
      status: 200,
      headers: { ...rateLimitHeaders, 'Content-Type': 'application/json' },
    })
  } catch (err) {
    console.error('[/api/coalition] Error:', err)
    const message = err instanceof Error ? err.message : 'Internal server error'
    const body: ApiResponse<never> = { success: false, error: message }
    return NextResponse.json(body, { status: 500, headers: rateLimitHeaders })
  }
}

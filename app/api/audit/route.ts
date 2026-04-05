import { NextRequest, NextResponse } from 'next/server'
import { extractIp, checkRateLimit } from '@/lib/rate-limit'
import { scoreAudit } from '@/lib/scoring'
import { getModulesForStrategies } from '@/lib/modules'
import type { AuditRequest, AuditResponse, ApiResponse } from '@/lib/types'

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
  let input: AuditRequest
  try {
    input = (await request.json()) as AuditRequest
  } catch {
    const body: ApiResponse<never> = { success: false, error: 'Invalid JSON body' }
    return NextResponse.json(body, { status: 400, headers: rateLimitHeaders })
  }

  const required: (keyof AuditRequest)[] = [
    'name',
    'description',
    'audience',
    'budget',
    'channels',
    'timePreference',
    'hasApi',
    'hasUserData',
  ]
  const missing = required.filter((k) => input[k] === undefined || input[k] === null || input[k] === '')
  if (missing.length > 0) {
    const body: ApiResponse<never> = {
      success: false,
      error: `Missing required fields: ${missing.join(', ')}`,
    }
    return NextResponse.json(body, { status: 400, headers: rateLimitHeaders })
  }

  // Valid budget values
  const validBudgets = ['zero', 'low', 'medium', 'high']
  if (!validBudgets.includes(input.budget)) {
    const body: ApiResponse<never> = {
      success: false,
      error: `budget must be one of: ${validBudgets.join(', ')}`,
    }
    return NextResponse.json(body, { status: 400, headers: rateLimitHeaders })
  }

  // Valid timePreference values
  const validTimePreferences = ['quick', 'compounding', 'both']
  if (!validTimePreferences.includes(input.timePreference)) {
    const body: ApiResponse<never> = {
      success: false,
      error: `timePreference must be one of: ${validTimePreferences.join(', ')}`,
    }
    return NextResponse.json(body, { status: 400, headers: rateLimitHeaders })
  }

  // Score strategies
  try {
    const { strategies, recommended } = await scoreAudit(input)
    const moduleFiles = getModulesForStrategies(recommended)

    const result: AuditResponse = { strategies, recommended, moduleFiles }
    const body: ApiResponse<AuditResponse> = { success: true, result }

    return NextResponse.json(body, {
      status: 200,
      headers: { ...rateLimitHeaders, 'Content-Type': 'application/json' },
    })
  } catch (err) {
    console.error('[/api/audit] Error:', err)
    const message = err instanceof Error ? err.message : 'Internal server error'
    const body: ApiResponse<never> = { success: false, error: message }
    return NextResponse.json(body, { status: 500, headers: rateLimitHeaders })
  }
}

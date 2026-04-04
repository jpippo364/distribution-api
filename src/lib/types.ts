/**
 * Shared types for distribution-api endpoints.
 */

// ─── Audit Types ─────────────────────────────────────────────────────────────

export interface AuditRequest {
  name: string
  description: string
  audience: string
  budget: 'zero' | 'low' | 'medium' | 'high'
  channels: string[]
  timePreference: 'quick' | 'compounding' | 'both'
  hasApi: boolean
  hasUserData: boolean
  productType?: string
  techStack?: string
}

export interface AuditStrategy {
  strategy: string
  module: string
  scores: {
    product_type_fit: number
    audience_fit: number
    channel_overlap: number
    budget_viability: number
    technical_feasibility: number
    time_to_impact: number
  }
  total: number
  rationale: string
}

export interface AuditResponse {
  strategies: AuditStrategy[]
  recommended: AuditStrategy[]
  moduleFiles: Record<string, Record<string, string>>
}

// ─── Coalition Types ──────────────────────────────────────────────────────────

export interface ProjectBrief {
  name: string
  description: string
  audience: string
  channels?: string
  traffic?: string
  stage?: string
  outputType?: string
  inputType?: string
}

export type OpportunityType =
  | 'audience_overlap'
  | 'toolchain_complementarity'
  | 'content_swap'
  | 'funnel_handoff'
  | 'shared_credibility'
  | 'co_launch'

export interface ScoredOpportunity {
  type: OpportunityType
  impactScore: number
  impactRank: number
  effort: 'low' | 'medium' | 'high'
  rationale: string
  startHere: string
  viable: boolean
}

export interface CoalitionRequest {
  projectA: ProjectBrief
  projectB: ProjectBrief
}

export interface CoalitionResponse {
  opportunities: ScoredOpportunity[]
  topPlays: ScoredOpportunity[]
  headline: string
  moduleFiles: Record<string, Record<string, string>>
}

// ─── API Envelope ─────────────────────────────────────────────────────────────

export type ApiResponse<T> =
  | { success: true; result: T }
  | { success: false; error: string }

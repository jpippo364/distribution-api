/**
 * Scoring engine for distribution audit and coalition analysis.
 *
 * Ports logic from:
 * - ~/.claude/skills/distribute-audit/SKILL.md (audit scoring)
 * - ~/distribution-toolkit/modules/08-coalition-distribution/engine/score.ts (coalition scoring)
 */

import type { AuditRequest, AuditStrategy, ScoredOpportunity, ProjectBrief } from './types.js'

const GCP_PROJECT = process.env.VERTEX_PROJECT_ID ?? process.env.GOOGLE_CLOUD_PROJECT ?? 'clawdio-toolkit'
const GCP_LOCATION = 'us-central1'
const MODEL = 'gemini-2.5-flash'

// ─── Vertex AI Gemini client (lazy init) ─────────────────────────────────────

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let modelInstance: any = null

async function getVertexModel() {
  const { VertexAI } = await import('@google-cloud/vertexai')

  // On Vercel: inject service account JSON via env var
  const credJson = process.env.GCP_SERVICE_ACCOUNT_JSON
  if (credJson) {
    const creds = JSON.parse(credJson)
    const vertexAI = new VertexAI({
      project: GCP_PROJECT,
      location: GCP_LOCATION,
      googleAuthOptions: { credentials: creds },
    })
    return vertexAI.getGenerativeModel({ model: MODEL })
  }

  // Local dev: uses GOOGLE_APPLICATION_CREDENTIALS from env
  const vertexAI = new VertexAI({ project: GCP_PROJECT, location: GCP_LOCATION })
  return vertexAI.getGenerativeModel({ model: MODEL })
}

// ─── Shared LLM caller (Gemini via Vertex AI) ───────────────────────────────

export async function callGemini(prompt: string, maxTokens = 2048): Promise<string> {
  if (!modelInstance) {
    modelInstance = await getVertexModel()
  }

  const result = await modelInstance.generateContent({
    contents: [{ role: 'user', parts: [{ text: prompt }] }],
    generationConfig: { maxOutputTokens: maxTokens },
  })

  const text = result.response.candidates?.[0]?.content?.parts?.[0]?.text
  if (!text) {
    throw new Error('Gemini returned empty response')
  }
  return text
}

// ─── Audit Scoring ────────────────────────────────────────────────────────────

export function buildAuditPrompt(input: AuditRequest): string {
  const existingChannels = input.channels.length > 0 ? input.channels.join(', ') : 'None'

  return `You are a distribution strategy expert. Score all 7 distribution strategies for this product.

## Product
Name: ${input.name}
Description: ${input.description}
Audience: ${input.audience}
Budget: ${input.budget} (zero=$0, low=<$50/mo, medium=$50-500/mo, high=$500+)
Existing channels: ${existingChannels}
Time preference: ${input.timePreference} (quick=1-2 weeks, compounding=2-6 months, both=layer both)
Has API: ${input.hasApi}
Has per-user data/activity tracking: ${input.hasUserData}
${input.productType ? `Product type: ${input.productType}` : ''}
${input.techStack ? `Tech stack: ${input.techStack}` : ''}

---

## The 7 Strategies to Score

1. MCP Distribution — Wrap product API in MCP server, publish to Smithery and Glama registries
2. Programmatic SEO — Generate thousands of long-tail search pages from a dataset
3. Free Tool Funnel — Build a grader/analyzer with AI analysis, email gate for full results
4. AEO + Schema — Optimize for AI search citation with JSON-LD structured data
5. Viral Artifacts — Satori pipeline: user data + template → branded PNG card, share URLs
6. Newsletter Acquisition — Buy an existing niche newsletter audience
7. Content Repurposing — One pillar piece → tweet threads + LinkedIn + newsletter + quote graphics

---

## The 6 Scoring Criteria (each 1-5)

- product_type_fit: Does this strategy match what the product IS?
- audience_fit: Does the target audience respond to this channel?
- channel_overlap: INVERSE scored. High existing coverage = LOWER score (diminishing returns). Uncovered gaps = higher score.
- budget_viability: Can the user afford what this strategy requires?
- technical_feasibility: Can this be built with the current stack and product surface?
- time_to_impact: Does the strategy's time-to-impact match the user's urgency preference?

---

## Hard Scoring Rules (apply these without exception)

1. channel_overlap is INVERSE: if user already has that channel working, score it LOWER on this criterion.
2. Newsletter acquisition budget gate:
   - budget=zero → budget_viability=1
   - budget=low → budget_viability=2
   - budget=medium or high → score normally
3. MCP budget: Always 5 for budget_viability (free to implement).
4. MCP technical gate: If hasApi=false, MCP gets technical_feasibility=1.
5. Viral technical gate: If hasUserData=false, Viral Artifacts gets technical_feasibility=1.
6. Be harsh and differentiated. Score 3 is average. Most strategies should NOT score 4+ on every criterion. Force differentiation — the point is to identify what's actually right for THIS product. If all strategies score 20+/30, your scoring lacks signal.

---

## Output Format

Respond ONLY with a valid JSON array of exactly 7 objects. No text outside the JSON.

[
  {
    "strategy": "MCP Distribution",
    "module": "01-mcp-distribution",
    "scores": {
      "product_type_fit": N,
      "audience_fit": N,
      "channel_overlap": N,
      "budget_viability": N,
      "technical_feasibility": N,
      "time_to_impact": N
    },
    "total": N,
    "rationale": "2-3 sentences specific to THIS product. Reference the actual product name, tech stack, or audience details."
  },
  {
    "strategy": "Programmatic SEO",
    "module": "02-programmatic-seo",
    ...
  },
  {
    "strategy": "Free Tool Funnel",
    "module": "03-free-tool-funnel",
    ...
  },
  {
    "strategy": "AEO + Schema",
    "module": "04-aeo-schema",
    ...
  },
  {
    "strategy": "Viral Artifacts",
    "module": "05-viral-artifacts",
    ...
  },
  {
    "strategy": "Newsletter Acquisition",
    "module": "06-newsletter-acquisition",
    ...
  },
  {
    "strategy": "Content Repurposing",
    "module": "07-content-repurposing",
    ...
  }
]

The "total" field must equal the sum of all 6 scores.`
}

function extractJsonArray(raw: string): string {
  // Strip markdown code fences
  let cleaned = raw.replace(/```(?:json)?\s*/g, '').replace(/```\s*/g, '')
  // Use lazy match to get first complete JSON array
  const jsonMatch = cleaned.match(/\[[\s\S]*?\n\]/)
  if (jsonMatch) return jsonMatch[0]
  // Fallback: greedy match
  const greedyMatch = cleaned.match(/\[[\s\S]*\]/)
  if (greedyMatch) return greedyMatch[0]
  throw new Error('No JSON array found in LLM response')
}

export function parseAuditScores(raw: string): AuditStrategy[] {
  const jsonStr = extractJsonArray(raw)
  const parsed = JSON.parse(jsonStr) as AuditStrategy[]
  if (!Array.isArray(parsed) || parsed.length === 0) {
    throw new Error('Parsed audit result is not a non-empty array')
  }
  // Sort by total descending
  return parsed.sort((a, b) => b.total - a.total)
}

export async function scoreAudit(
  input: AuditRequest
): Promise<{ strategies: AuditStrategy[]; recommended: AuditStrategy[] }> {
  const prompt = buildAuditPrompt(input)
  const raw = await callGemini(prompt, 3000)
  const strategies = parseAuditScores(raw)

  // Top 2-3: include 3rd if within 3 points of 2nd
  const recommended: AuditStrategy[] = [strategies[0], strategies[1]]
  if (strategies[2] && strategies[1].total - strategies[2].total <= 3) {
    recommended.push(strategies[2])
  }

  return { strategies, recommended }
}

// ─── Coalition Scoring ────────────────────────────────────────────────────────

const OPPORTUNITY_LABELS: Record<string, string> = {
  audience_overlap: 'Audience Overlap',
  toolchain_complementarity: 'Tool Chain Complementarity',
  content_swap: 'Content Swap',
  funnel_handoff: 'Funnel Handoff',
  shared_credibility: 'Shared Credibility',
  co_launch: 'Co-Launch',
}

export function buildCoalitionPrompt(projectA: ProjectBrief, projectB: ProjectBrief): string {
  const projects = [projectA, projectB]
  const projectSections = projects
    .map(
      (p, i) => `## Project ${String.fromCharCode(65 + i)}: ${p.name}
Description: ${p.description}
Audience: ${p.audience}
${p.channels ? `Current channels: ${p.channels}` : ''}
${p.traffic ? `Traffic/users: ${p.traffic}` : ''}
${p.stage ? `Stage: ${p.stage}` : ''}
${p.outputType ? `Output type: ${p.outputType}` : ''}
${p.inputType ? `Input needed: ${p.inputType}` : ''}`
    )
    .join('\n\n')

  return `You are a distribution strategy expert. Analyze these 2 projects and score 6 cross-distribution opportunities between them.

${projectSections}

---

Score each of the following 6 opportunity types. For each, provide:
- impactScore: 0-10 (0 = no fit, 10 = perfect fit)
- effort: "low" | "medium" | "high"
- rationale: 2-4 sentences explaining why this score — be specific to these projects
- startHere: The exact first action to take (one concrete sentence)
- viable: true if impactScore >= 4, false otherwise

The 6 opportunity types to score:

1. audience_overlap — Same people, different pain points. Score high if the two products serve the same user persona at different moments or for different needs.

2. toolchain_complementarity — A's output feeds B's input. Score high if one product produces something the other product consumes.

3. content_swap — A creates content B's audience wants. Score high if one project has a content production advantage that would serve the other's audience.

4. funnel_handoff — A's users graduate to needing B. Score high if one product serves beginner/early-stage users who will eventually need the more advanced/specialized product.

5. shared_credibility — Two unknowns vouch publicly. Score high if both are early-stage without strong brand recognition, and a public mutual endorsement would meaningfully boost both.

6. co_launch — Simultaneous announcements double the launch surface. Score high if both are at similar launch readiness and their audiences don't overlap much.

Respond ONLY with a valid JSON array. No explanation outside the JSON.

Format:
[
  {
    "type": "audience_overlap",
    "impactScore": 8,
    "effort": "low",
    "rationale": "Both products target...",
    "startHere": "...",
    "viable": true
  },
  ...all 6 types...
]`
}

export function buildHeadlinePrompt(
  projectA: ProjectBrief,
  projectB: ProjectBrief,
  topOpportunity: { type: string; startHere: string }
): string {
  const projectNames = `${projectA.name} + ${projectB.name}`
  const topType = OPPORTUNITY_LABELS[topOpportunity.type] ?? topOpportunity.type

  return `Write a single sentence (max 20 words) summarizing the strongest coalition angle for ${projectNames}.

The top opportunity is: ${topType}
Start here: ${topOpportunity.startHere}

Respond with only the sentence — no quotes, no explanation.`
}

interface RawOpportunityScore {
  type: string
  impactScore: number
  effort: 'low' | 'medium' | 'high'
  rationale: string
  startHere: string
  viable: boolean
}

export async function scoreCoalition(
  projectA: ProjectBrief,
  projectB: ProjectBrief
): Promise<{ opportunities: ScoredOpportunity[]; topPlays: ScoredOpportunity[]; headline: string }> {
  const scoringPrompt = buildCoalitionPrompt(projectA, projectB)
  const rawResponse = await callGemini(scoringPrompt, 2048)

  const jsonStr = extractJsonArray(rawResponse)
  const rawScores = JSON.parse(jsonStr) as RawOpportunityScore[]
  if (!Array.isArray(rawScores) || rawScores.length === 0) {
    throw new Error('Parsed coalition result is not a non-empty array')
  }

  // Sort by impact score descending and assign ranks
  const sorted = [...rawScores].sort((a, b) => b.impactScore - a.impactScore)
  const opportunities: ScoredOpportunity[] = sorted.map((raw, index) => ({
    type: raw.type as ScoredOpportunity['type'],
    impactScore: raw.impactScore,
    impactRank: index + 1,
    effort: raw.effort,
    rationale: raw.rationale,
    startHere: raw.startHere,
    viable: raw.viable,
  }))

  const topPlays = opportunities.filter((o) => o.viable).slice(0, 3)

  // Generate headline based on top viable opportunity
  const topViable = sorted.filter((o) => o.viable)[0]
  const headlinePrompt = buildHeadlinePrompt(projectA, projectB, {
    type: topViable?.type ?? sorted[0].type,
    startHere: topViable?.startHere ?? sorted[0].startHere,
  })
  const headline = (await callGemini(headlinePrompt, 200)).trim()

  return { opportunities, topPlays, headline }
}

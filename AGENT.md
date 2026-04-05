# Distribution API — Agent Instructions

Any AI coding agent can follow these instructions to autonomously run a distribution audit on a
software project. No human input required (except for `budget` and `timePreference` if they cannot
be inferred).

You analyze the project's codebase, call the audit API with structured input, and write the
returned strategy files directly into the project directory.

---

## Which Endpoint?

- **Use `/api/audit`** for a single project — returns scored distribution strategies and implementation files.
- **Use `/api/coalition`** when you have two projects and want cross-promotion opportunities.

---

## Step-by-Step Instructions

### Step 1: Read the project

Open and read the following files (use whichever exist):

- `README.md` — primary source of what the product does and who it's for
- `package.json` / `pyproject.toml` / `Cargo.toml` / `go.mod` — product name and tech stack
- `docs/` directory — deeper product docs if present
- Landing page copy (e.g. `app/page.tsx`, `index.html`) — audience signals

Your goal: understand what the product does, who uses it, and what distribution already exists.

### Step 2: Build the AuditRequest JSON

Fill in each field using the rules below:

```
name
  → package.json "name" field, or the H1/title from README.md

description
  → 1–3 sentence summary of what the product does. Write it from the README's "what is this"
    section. Be specific — "AI-powered X for Y" is better than "a developer tool".

audience
  → Who uses this? Look for: "built for", "designed for", "target", persona language in README,
    pricing page copy, or testimonials. Infer from product type if not explicit.

    Concrete examples:
    - CLI tool with npm publish → "developers who build and publish npm packages"
    - Next.js SaaS with Stripe integration → "small business owners or teams paying for SaaS tools"
    - Python data viz library → "data scientists and analysts working in Python"

    Default fallback: If nothing specific is found, use "[product type] builders" — e.g. "CLI tool builders", "API service builders".

budget
  → Ask the user if not obvious. Default: "zero" for open source or hobby projects.
  Values:
    "zero"   = $0/month marketing budget
    "low"    = under $50/month
    "medium" = $50–$500/month
    "high"   = $500+/month

channels
  → Scan the codebase and README for existing distribution. Return as an array of strings.
  Check for:
    - Twitter/X links in README → "twitter"
    - Blog directory (posts/, blog/, articles/) → "blog"
    - RSS feed → "rss"
    - Newsletter signup or email capture → "newsletter"
    - MCP server config (mcp.json, smithery.yaml) → "mcp"
    - SEO sitemap.xml or generateSitemap → "seo"
    - YouTube/TikTok links → "youtube", "tiktok"
    - Product Hunt badge → "product-hunt"
    - GitHub repo (almost always present) → "github"
  If nothing distribution-specific exists: []

  **Note:** Most software projects have at least `"github"` as a channel. An empty array `[]` is unusual — if you derive no channels, double-check that the project doesn't have a GitHub repo, README links, or any public presence before submitting `[]`.

timePreference
  → Ask the user if unsure. Default: "both"
  Values:
    "quick"       = wants results in 1–2 weeks
    "compounding" = building long-term, 2–6 month horizon
    "both"        = open to either

hasApi
  → true if ANY of these exist:
    - API route files (app/api/, pages/api/, routes/, src/routes/)
    - OpenAPI spec (openapi.yaml, swagger.json)
    - GraphQL schema
    - MCP server configuration
    - REST client documentation
  Otherwise false.

hasUserData
  → true if the product tracks per-user state:
    - Auth system (next-auth, passport, supabase auth, clerk)
    - User model in DB schema
    - Analytics beyond pageviews (user events, session tracking)
    - Dashboard with per-user data
    - User profiles
  Otherwise false.

productType (optional)
  → Infer from the codebase. Common values:
    "SaaS", "CLI tool", "npm library", "API service", "marketplace", "mobile app",
    "browser extension", "MCP server", "developer tool", "content platform"

techStack (optional)
  → Primary framework from package.json devDependencies or dependencies.
  Examples: "Next.js + Supabase", "FastAPI + PostgreSQL", "Electron + React", "Rust CLI"
```

> **Note:** You can save the derived JSON to `distribution/audit-request.json` before calling the API.
> This lets you (or the user) retry manually if rate-limited:
> ```bash
> curl -s -X POST https://distribution-api.vercel.app/api/audit \
>   -H "Content-Type: application/json" \
>   -d @distribution/audit-request.json
> ```

### Step 3: Call the API

```bash
curl -s -X POST https://distribution-api.vercel.app/api/audit \
  -H "Content-Type: application/json" \
  -d '{
    "name": "YourProduct",
    "description": "What it does in 1-3 sentences.",
    "audience": "Who uses it.",
    "budget": "zero",
    "channels": ["github"],
    "timePreference": "both",
    "hasApi": true,
    "hasUserData": false,
    "productType": "SaaS",
    "techStack": "Next.js"
  }'
```

Or with fetch in Node/Bun/TypeScript:

```typescript
const response = await fetch('https://distribution-api.vercel.app/api/audit', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(auditRequest),
})
const data = await response.json()
```

### Step 4: Parse the response

The response is wrapped in an API envelope:

```json
{ "success": true, "result": { ... } }
// or
{ "success": false, "error": "Rate limit exceeded. Maximum 5 requests per 24 hours." }
```

Check `data.success`. If `false`, log `data.error` and stop.

**Error handling by status:**

- **429 (rate limit):** Stop. Report the rate limit reset time from `X-RateLimit-Reset` header. The saved `distribution/audit-request.json` lets the user retry later.
- **500 (server error):** Retry once after 5 seconds. If the second attempt also returns `success: false` with a non-rate-limit error, report the error message and stop. Do not retry more than once.
- **400 (validation):** Fix the request fields based on the error message and retry.

If `true`, the result has three fields:

- `result.strategies` — all 7 strategies scored (for transparency)
- `result.recommended` — top 2–3 strategies (the ones to act on)
- `result.moduleFiles` — implementation files for recommended strategies

### Step 5: Write module files

`result.moduleFiles` has this shape:

```json
{
  "MCP Distribution": {
    "README.md": "# MCP Distribution Module\n...",
    "templates/smithery.yaml": "displayName: ...",
    "scripts/submit.sh": "#!/bin/bash\n..."
  },
  "Programmatic SEO": {
    "README.md": "# Programmatic SEO Module\n...",
    "scripts/seed-pages.ts": "import { createClient } from ..."
  }
}
```

For each strategy in `result.moduleFiles`:
1. Create the directory `distribution/{strategy-slug}/` in the project root
   - Slugify the strategy name: lowercase, spaces → hyphens
   - Example: "MCP Distribution" → `distribution/mcp-distribution/`
2. For each file path key in the strategy object:
   - Create any subdirectories in the path
   - Write the file content exactly as provided
3. Report which files were created

Do NOT modify or summarize the file contents — write them as-is.

### Step 6: Report summary

After writing files, output:

```
Distribution audit complete.

Recommended strategies:
  1. MCP Distribution (score: 28/30)
  2. Programmatic SEO (score: 24/30)

Files written:
  distribution/mcp-distribution/README.md
  distribution/mcp-distribution/templates/smithery.yaml
  distribution/mcp-distribution/scripts/submit.sh
  distribution/programmatic-seo/README.md
  distribution/programmatic-seo/scripts/seed-pages.ts

Rate limit remaining: 4 requests (resets in 23h 42m)
```

---

## API Reference

**Endpoint:** `POST https://distribution-api.vercel.app/api/audit`

**Content-Type:** `application/json`

### AuditRequest

```typescript
{
  name: string              // Product name. Required.
  description: string       // 1–3 sentence description. Required.
  audience: string          // Target users. Required.
  budget: 'zero' | 'low' | 'medium' | 'high'
                            // zero=$0, low=<$50/mo, medium=$50-500/mo, high=$500+/mo. Required.
  channels: string[]        // Existing distribution channels. Required. Pass [] if none.
  timePreference: 'quick' | 'compounding' | 'both'
                            // quick=1-2wk results, compounding=2-6mo, both=no preference. Required.
  hasApi: boolean           // Does the product expose any API? Required.
  hasUserData: boolean      // Does the product track per-user data? Required.
  productType?: string      // Optional. e.g. "SaaS", "CLI tool", "marketplace"
  techStack?: string        // Optional. e.g. "Next.js + Supabase", "FastAPI"
}
```

### AuditResponse (inside `result`)

```typescript
{
  strategies: AuditStrategy[]   // All 7 strategies scored
  recommended: AuditStrategy[]  // Top 2–3 (act on these)
  moduleFiles: Record<string, Record<string, string>>
  // moduleFiles shape: { strategyName: { "relative/file/path": "file content" } }
}

interface AuditStrategy {
  strategy: string  // Strategy name (e.g. "MCP Distribution")
  module: string    // Module slug (e.g. "01-mcp-distribution")
  scores: {
    product_type_fit: number       // 1–5
    audience_fit: number           // 1–5
    channel_overlap: number        // 1–5 (inverse: 5 = no existing coverage = high opportunity)
    budget_viability: number       // 1–5
    technical_feasibility: number  // 1–5
    time_to_impact: number         // 1–5
  }
  total: number      // Sum of scores (max 30)
  rationale: string  // LLM explanation of the score
}
```

### Response Headers

```
X-RateLimit-Remaining: 4         # How many requests left in this 24h window
X-RateLimit-Reset: 1712345678    # Unix timestamp when the window resets
```

### Error Responses

| Status | Meaning                     |
|--------|-----------------------------|
| 400    | Missing required fields or invalid values |
| 429    | Rate limit exceeded (5/24h per IP) |
| 500    | Internal server error (try again) |

---

## Example

### Project context

A SaaS tool called "ReplyKit" that helps customer support teams write faster email replies using
AI. Built with Next.js + Supabase. Has user accounts and a REST API. No existing distribution
beyond a GitHub repo.

### Derived AuditRequest

```json
{
  "name": "ReplyKit",
  "description": "AI-powered email reply assistant for customer support teams. Generates context-aware reply drafts from your support inbox, cutting average response time by 60%.",
  "audience": "Customer support managers and agents at SaaS companies with 10–200 person teams",
  "budget": "low",
  "channels": ["github"],
  "timePreference": "both",
  "hasApi": true,
  "hasUserData": true,
  "productType": "SaaS",
  "techStack": "Next.js + Supabase"
}
```

### Abbreviated response

```json
{
  "success": true,
  "result": {
    "strategies": [
      {
        "strategy": "Free Tool Funnel",
        "module": "03-free-tool-funnel",
        "scores": {
          "product_type_fit": 5,
          "audience_fit": 5,
          "channel_overlap": 4,
          "budget_viability": 5,
          "technical_feasibility": 5,
          "time_to_impact": 4
        },
        "total": 28,
        "rationale": "SaaS with user data is ideal for a free tier conversion funnel. Support teams actively search for productivity tools — a free reply analyzer would capture high-intent traffic with immediate upgrade paths."
      },
      {
        "strategy": "Programmatic SEO",
        "module": "02-programmatic-seo",
        "scores": {
          "product_type_fit": 4,
          "audience_fit": 4,
          "channel_overlap": 4,
          "budget_viability": 4,
          "technical_feasibility": 4,
          "time_to_impact": 3
        },
        "total": 23,
        "rationale": "Support use cases have high search volume (\"how to reply to angry customer\", \"customer service email templates\"). Next.js makes programmatic page generation straightforward."
      }
    ],
    "recommended": [
      {
        "strategy": "Free Tool Funnel",
        "module": "03-free-tool-funnel",
        "scores": {
          "product_type_fit": 5,
          "audience_fit": 5,
          "channel_overlap": 4,
          "budget_viability": 5,
          "technical_feasibility": 5,
          "time_to_impact": 4
        },
        "total": 28,
        "rationale": "SaaS with user data is ideal for a free tier conversion funnel. Support teams actively search for productivity tools — a free reply analyzer would capture high-intent traffic with immediate upgrade paths."
      }
    ],
    "moduleFiles": {
      "Free Tool Funnel": {
        "README.md": "# Free Tool Funnel Module\n\nConvert high-intent visitors into paying customers...",
        "templates/grader-page.tsx": "// Paste this into your Next.js app/tools/[slug]/page.tsx\n..."
      }
    }
  }
}
```

### Files written

```
distribution/free-tool-funnel/README.md
distribution/free-tool-funnel/templates/grader-page.tsx
```

---

## Rate Limits

- **5 requests per 24 hours per IP**
- Check `X-RateLimit-Remaining` header before each call
- `X-RateLimit-Reset` is a Unix timestamp — subtract `Date.now()/1000` for seconds remaining
- Rate limit is per IP, not per API key

---

## Coalition Endpoint

`POST https://distribution-api.vercel.app/api/coalition`

Analyzes two projects for cross-promotion opportunities (audience overlap, toolchain fit, funnel
handoffs, etc.). Returns scored opportunities and ready-to-use collaboration playbooks.

```typescript
// CoalitionRequest
{
  projectA: {
    name: string
    description: string
    audience: string
    channels?: string    // Existing distribution channels as comma-separated string (e.g. "github,twitter")
    traffic?: string     // Traffic level: "0-1k", "1k-10k", "10k-100k", "100k+"
    stage?: string       // "pre-launch", "early", "growth", "mature"
    outputType?: string  // What the project produces: "leads", "content", "code", "data"
    inputType?: string   // What the project consumes: "users", "content", "code", "data"
  }
  projectB: { ... }     // Same shape as projectA
}
```

### Deriving Coalition Fields

When building a CoalitionRequest from a project's codebase, derive the optional fields as follows:

**traffic:**
- `"0-1k"` — pre-launch, no analytics, or no download/user signals
- `"1k-10k"` — shields.io download badge in README shows 1k+, OR analytics config exists (Vercel Analytics, Plausible, PostHog, etc.)
- `"10k-100k"` — download badge shows 10k+, or pricing page mentions enterprise tier
- `"100k+"` — npm weekly downloads 100k+, or explicit traffic claims in docs

**stage:**
- `"pre-launch"` — version < 1.0, no version tag, or no release history
- `"early"` — v1.x with recent commits (last 30 days)
- `"growth"` — has pricing page, payment integration (Stripe, LemonSqueezy), or active user onboarding
- `"mature"` — stable version number (3.x+), maintained changelog, infrequent breaking changes

**outputType** (what the project produces):
- `"leads"` — has email capture, CRM integration, or contact forms
- `"content"` — has blog, feed generation, newsletter, or content pipeline
- `"code"` — is a library, CLI tool, SDK, or developer framework
- `"data"` — produces datasets, exports, analytics reports, or API data

**inputType** (what the project consumes):
- `"users"` — has auth, onboarding flow, or user accounts
- `"content"` — consumes text, media, documents, or URLs
- `"code"` — processes source code, repos, or ASTs
- `"data"` — processes CSVs, JSON feeds, APIs, or database records

See `src/lib/types.ts` for the full `CoalitionResponse` schema including `ScoredOpportunity`.

### Coalition Workflow

Follow these steps to run a coalition analysis on two projects.

#### Step 1: Read both projects

For each project (A and B), read the same files listed in Step 1 of the audit workflow above.
Your goal: understand what each product does, who uses it, and how they might complement each other.

#### Step 2: Build two ProjectBrief objects

For each project, fill in the `ProjectBrief` fields using the derivation rules in the "Deriving Coalition Fields" section above:

```json
{
  "name": "ProjectA",
  "description": "What it does in 1-3 sentences.",
  "audience": "Who uses it.",
  "channels": "github,twitter",
  "traffic": "1k-10k",
  "stage": "early",
  "outputType": "code",
  "inputType": "users"
}
```

#### Step 3: Call the API

```bash
curl -s -X POST https://distribution-api.vercel.app/api/coalition \
  -H "Content-Type: application/json" \
  -d '{
    "projectA": { ...projectA brief... },
    "projectB": { ...projectB brief... }
  }'
```

#### Step 4: Parse the response

Same envelope as audit — check `data.success`. If `false`, log `data.error` and stop.

If `true`, the result has four fields:
- `result.opportunities` — all scored cross-promotion opportunities
- `result.topPlays` — highest-impact opportunities (act on these)
- `result.headline` — one-line summary of the coalition potential
- `result.moduleFiles` — implementation files for coalition strategies

#### Step 5: Write module files

Same file-writing procedure as audit Step 5. Create `distribution/{strategy-slug}/` directories and write files as-is.

#### Step 6: Report summary

```
Coalition analysis complete.

Headline: [result.headline]

Top plays:
  1. [type] (impact: [impactScore]/10, effort: [effort])
     → [startHere]
  2. ...

Files written:
  distribution/coalition-distribution/README.md
  ...
```

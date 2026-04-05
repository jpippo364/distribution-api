# Distribution API

A REST API that audits any software product and returns the top 2–3 distribution strategies with
ready-to-use implementation files (playbooks, scripts, templates).

POST a description of your product. Get back personalized strategy recommendations and the files
to execute them.

---

## Endpoints

| Method | Path | Description |
|--------|------|-------------|
| POST | `/api/audit` | Distribution audit — score all 7 strategies, return top 2–3 with implementation files |
| POST | `/api/coalition` | Coalition analysis — find cross-promotion opportunities between two projects |

**Base URL:** `https://distribution-api.vercel.app`

---

## Quick Start

```bash
curl -s -X POST https://distribution-api.vercel.app/api/audit \
  -H "Content-Type: application/json" \
  -d '{
    "name": "MyProduct",
    "description": "A developer tool that auto-generates API documentation from TypeScript types.",
    "audience": "Indie developers and small engineering teams building APIs",
    "budget": "zero",
    "channels": ["github"],
    "timePreference": "both",
    "hasApi": true,
    "hasUserData": false,
    "productType": "CLI tool",
    "techStack": "TypeScript + Bun"
  }'
```

Response shape:

```json
{
  "success": true,
  "result": {
    "strategies": [ ...all 7 scored... ],
    "recommended": [ ...top 2-3... ],
    "moduleFiles": {
      "MCP Distribution": {
        "README.md": "...",
        "templates/smithery.yaml": "...",
        "scripts/submit.sh": "..."
      }
    }
  }
}
```

---

## Agent Integration

AI coding agents can autonomously run distribution audits on any codebase.

See [AGENT.md](./AGENT.md) for complete step-by-step instructions — including how to derive each
request field from the codebase, parse the response, and write the returned files to disk.

**Quick command (uses claude CLI for automatic analysis):**

```bash
./scripts/distribute.sh /path/to/your/project
```

**Or paste `AGENT.md` directly into your agent's instructions:**

```
CLAUDE.md, .cursorrules, system prompt — wherever your agent reads its operating context.
The instructions are self-contained and work with any LLM-based agent.
```

---

## How It Works

1. You POST your product details (name, description, audience, budget, channels, etc.)
2. Gemini scores your product against all 7 distribution strategies across 6 criteria
3. The API recommends the top 2–3 strategies with the best fit for your product
4. Implementation files (playbooks, templates, scripts) for the recommended strategies are
   returned inline — no additional requests needed

All 7 strategy scores are included in the response for full transparency.

---

## The 7 Strategies

| # | Strategy | What It Does |
|---|----------|-------------|
| 1 | MCP Distribution | Publish as an MCP server to reach AI agent ecosystems |
| 2 | Programmatic SEO | Generate thousands of targeted landing pages at scale |
| 3 | Free Tool Funnel | Convert high-intent visitors with a free version or grader tool |
| 4 | AEO + Schema | Capture AI-generated answers with structured data and FAQ content |
| 5 | Viral Artifacts | Create shareable assets (cards, reports, embeds) that spread the product |
| 6 | Newsletter Acquisition | Build a subscriber list as a compounding distribution asset |
| 7 | Content Repurposing | Turn one piece of content into multi-platform distribution automatically |

---

## Rate Limits

- 5 requests per 24 hours per IP
- Response headers: `X-RateLimit-Remaining`, `X-RateLimit-Reset` (Unix timestamp)

---

## Development

```bash
bun install
bun dev        # Local dev server on http://localhost:3000
bun run build  # Production build
```

Deployed on Vercel. Environment variables required: `GEMINI_API_KEY` (strategy scoring engine).

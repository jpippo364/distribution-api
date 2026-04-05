#!/usr/bin/env bash
# distribute.sh — Run a distribution audit on a project directory
#
# Usage:
#   ./scripts/distribute.sh [PROJECT_DIR]
#
# PROJECT_DIR defaults to the current working directory.
#
# Docs:    https://github.com/jpippo364/distribution-api/blob/master/AGENT.md
# API:     https://distribution-api.vercel.app
#
# Requires: curl
# Optional: claude CLI (for automatic payload generation), jq (for pretty output + file extraction)
#           llm CLI as alternative to claude (pip install llm)
#
# Output: Writes strategy files to PROJECT_DIR/distribution/
#
# Rate limit: 5 requests per 24 hours per IP.

set -euo pipefail

AUDIT_URL="https://distribution-api.vercel.app/api/audit"

# ─── Args ────────────────────────────────────────────────────────────────────

if [[ "${1:-}" == "--help" || "${1:-}" == "-h" ]]; then
  echo "Usage: distribute.sh [PROJECT_DIR]"
  echo ""
  echo "Analyzes a project directory and calls the Distribution API to get"
  echo "personalized distribution strategy recommendations."
  echo ""
  echo "Output files are written to PROJECT_DIR/distribution/"
  echo ""
  echo "Options:"
  echo "  --help    Show this help message"
  echo ""
  echo "Requirements:"
  echo "  curl      Required (for API call)"
  echo "  claude    Optional (for automatic payload generation from codebase)"
  echo "  llm       Optional (alternative to claude — pip install llm)"
  echo "  jq        Optional (for file extraction; falls back to raw JSON output)"
  exit 0
fi

PROJECT_DIR="${1:-$(pwd)}"

if [[ ! -d "$PROJECT_DIR" ]]; then
  echo "ERROR: Directory not found: $PROJECT_DIR"
  exit 1
fi

echo "Distribution API — Audit Runner"
echo "================================"
echo "Project: $PROJECT_DIR"
echo ""

# ─── Check dependencies ──────────────────────────────────────────────────────

if ! command -v curl &>/dev/null; then
  echo "ERROR: curl is required but not installed."
  exit 1
fi

HAS_CLAUDE=false
if command -v claude &>/dev/null; then
  HAS_CLAUDE=true
fi

HAS_LLM=false
if command -v llm &>/dev/null; then
  HAS_LLM=true
fi

HAS_JQ=false
if command -v jq &>/dev/null; then
  HAS_JQ=true
fi

# ─── Build JSON payload ──────────────────────────────────────────────────────

AUDIT_SCHEMA='{
  "name": "string — product name",
  "description": "string — 1-3 sentences describing what the product does",
  "audience": "string — who the target users are",
  "budget": "zero | low | medium | high — zero=$0, low=<$50/mo, medium=$50-500/mo, high=$500+/mo",
  "channels": ["array of existing distribution channels, e.g. github, twitter, blog, newsletter, mcp"],
  "timePreference": "quick | compounding | both — quick=1-2wk results, compounding=2-6mo, both=no preference",
  "hasApi": "boolean — does the product expose any API or MCP server?",
  "hasUserData": "boolean — does the product track per-user data or have auth?",
  "productType": "optional string — e.g. SaaS, CLI tool, npm library, marketplace",
  "techStack": "optional string — e.g. Next.js + Supabase, FastAPI, Rust CLI"
}'

PAYLOAD=""

if [[ "$HAS_CLAUDE" == true ]]; then
  echo "Analyzing project with claude CLI..."
  echo "(Reading README.md, package.json, and project structure)"
  echo ""

  PAYLOAD=$(claude -p "You are analyzing a software project to prepare a distribution audit API request.

Read the project at: $PROJECT_DIR

Specifically check (if they exist):
- $PROJECT_DIR/README.md
- $PROJECT_DIR/package.json (or pyproject.toml, Cargo.toml, go.mod)
- $PROJECT_DIR/docs/ directory
- Any landing page files (app/page.tsx, index.html)

Based on what you find, generate a JSON object matching this EXACT schema:
$AUDIT_SCHEMA

Rules for each field:
- name: from package.json \"name\" or README title (H1)
- description: 1-3 sentences about what the product does, from README
- audience: who uses this (look for \"built for\", \"designed for\", persona language)
- budget: use \"zero\" as default if unclear or open source
- channels: scan for twitter/X links, blog dirs, rss feeds, newsletter signups, MCP configs, sitemaps. Use [] if none found.
- timePreference: use \"both\" as default
- hasApi: true if API routes, OpenAPI spec, GraphQL, or MCP server exist
- hasUserData: true if auth system, user model, or per-user analytics exist
- productType: infer from codebase structure
- techStack: primary framework from dependencies

Output ONLY valid JSON. No explanation, no markdown, no code blocks. Just the raw JSON object." \
    --max-turns 1 \
    --cwd "$PROJECT_DIR" 2>/dev/null) || true

  # Validate JSON
  if [[ -z "$PAYLOAD" ]] || ! echo "$PAYLOAD" | python3 -m json.tool &>/dev/null 2>&1; then
    echo "WARNING: claude CLI did not return valid JSON. Falling back to manual input."
    PAYLOAD=""
  else
    echo "Payload generated successfully."
    echo ""
  fi
fi

if [[ -z "$PAYLOAD" ]] && [[ "$HAS_LLM" == true ]]; then
  echo "Analyzing project with llm CLI..."
  echo "(Reading README.md, package.json, and project structure)"
  echo ""

  # Gather project context by concatenating key files
  CONTEXT=""
  for f in README.md package.json pyproject.toml Cargo.toml go.mod; do
    if [[ -f "$PROJECT_DIR/$f" ]]; then
      CONTEXT+="=== $f ===
$(cat "$PROJECT_DIR/$f")

"
    fi
  done
  # Include landing page if present
  for f in app/page.tsx index.html src/index.html; do
    if [[ -f "$PROJECT_DIR/$f" ]]; then
      CONTEXT+="=== $f ===
$(head -80 "$PROJECT_DIR/$f")

"
      break
    fi
  done

  LLM_PROMPT="You are analyzing a software project to prepare a distribution audit API request.

Project files:
$CONTEXT

Based on the files above, generate a JSON object matching this EXACT schema:
$AUDIT_SCHEMA

Rules for each field:
- name: from package.json \"name\" or README title (H1)
- description: 1-3 sentences about what the product does, from README
- audience: who uses this (look for \"built for\", \"designed for\", persona language)
- budget: use \"zero\" as default if unclear or open source
- channels: scan for twitter/X links, blog dirs, rss feeds, newsletter signups, MCP configs, sitemaps. Use [] if none found.
- timePreference: use \"both\" as default
- hasApi: true if API routes, OpenAPI spec, GraphQL, or MCP server exist
- hasUserData: true if auth system, user model, or per-user analytics exist
- productType: infer from codebase structure
- techStack: primary framework from dependencies

Output ONLY valid JSON. No explanation, no markdown, no code blocks. Just the raw JSON object."

  PAYLOAD=$(llm "$LLM_PROMPT" 2>/dev/null) || true

  # Validate JSON
  if [[ -z "$PAYLOAD" ]] || ! echo "$PAYLOAD" | python3 -m json.tool &>/dev/null 2>&1; then
    echo "WARNING: llm CLI did not return valid JSON. Falling back to manual input."
    PAYLOAD=""
  else
    echo "Payload generated successfully."
    echo ""
  fi
fi

if [[ -z "$PAYLOAD" ]]; then
  echo "Manual payload entry required."
  echo ""
  echo "Fill in the following JSON and paste it when prompted."
  echo "Schema:"
  echo "$AUDIT_SCHEMA"
  echo ""
  echo "Paste your AuditRequest JSON (then press Enter + Ctrl-D):"
  PAYLOAD=$(cat)

  if [[ -z "$PAYLOAD" ]]; then
    echo "ERROR: No payload provided."
    exit 1
  fi
fi

# ─── Call the API ─────────────────────────────────────────────────────────────

echo "Calling Distribution API..."

HTTP_CODE=""
RESPONSE=""

RESPONSE=$(curl -s -w "\n__HTTP_STATUS__%{http_code}" \
  -X POST "$AUDIT_URL" \
  -H "Content-Type: application/json" \
  -d "$PAYLOAD")

HTTP_CODE=$(echo "$RESPONSE" | grep -oE '__HTTP_STATUS__[0-9]+$' | grep -oE '[0-9]+$')
RESPONSE=$(echo "$RESPONSE" | sed 's/__HTTP_STATUS__[0-9]*$//')

if [[ -z "$HTTP_CODE" ]]; then
  echo "ERROR: No response from API. Check your internet connection."
  exit 1
fi

echo "HTTP $HTTP_CODE"

if [[ "$HTTP_CODE" == "429" ]]; then
  echo "ERROR: Rate limit exceeded. Maximum 5 requests per 24 hours per IP."
  echo "Response: $RESPONSE"
  exit 1
fi

if [[ "$HTTP_CODE" != "200" ]]; then
  echo "ERROR: API returned $HTTP_CODE"
  echo "Response: $RESPONSE"
  exit 1
fi

# ─── Check success field ──────────────────────────────────────────────────────

if [[ "$HAS_JQ" == true ]]; then
  SUCCESS=$(echo "$RESPONSE" | jq -r '.success')
else
  SUCCESS=$(echo "$RESPONSE" | python3 -c "import sys,json; d=json.load(sys.stdin); print(str(d.get('success',False)).lower())" 2>/dev/null || echo "unknown")
fi

if [[ "$SUCCESS" != "true" ]]; then
  if [[ "$HAS_JQ" == true ]]; then
    ERROR_MSG=$(echo "$RESPONSE" | jq -r '.error // "Unknown error"')
  else
    ERROR_MSG=$(echo "$RESPONSE" | python3 -c "import sys,json; d=json.load(sys.stdin); print(d.get('error','Unknown error'))" 2>/dev/null || echo "Unknown error")
  fi
  echo "ERROR: API returned failure: $ERROR_MSG"
  exit 1
fi

echo "Audit complete."
echo ""

# ─── Print recommended strategies ────────────────────────────────────────────

if [[ "$HAS_JQ" == true ]]; then
  echo "Recommended strategies:"
  echo "$RESPONSE" | jq -r '.result.recommended[] | "  \(.strategy) (score: \(.total)/30)\n    → \(.rationale | split(". ") | .[0])"'
  echo ""
else
  echo "Recommended strategies (install jq for formatted output):"
  python3 -c "
import sys, json
d = json.load(sys.stdin)
for s in d.get('result', {}).get('recommended', []):
    print(f\"  {s['strategy']} (score: {s['total']}/30)\")
" <<< "$RESPONSE"
  echo ""
fi

# ─── Write module files ───────────────────────────────────────────────────────

DIST_DIR="$PROJECT_DIR/distribution"
mkdir -p "$DIST_DIR"

echo "Writing module files to $DIST_DIR/..."

if [[ "$HAS_JQ" == true ]]; then
  # Use jq to extract files and write them
  STRATEGIES=$(echo "$RESPONSE" | jq -r '.result.moduleFiles | keys[]')

  while IFS= read -r strategy; do
    # Slugify: lowercase, strip +, spaces → hyphens, collapse double hyphens, strip leading/trailing
    slug=$(echo "$strategy" | tr '[:upper:]' '[:lower:]' | sed 's/+//g' | sed 's/ /-/g' | sed 's/[^a-z0-9-]//g' | sed 's/--*/-/g' | sed 's/^-//;s/-$//')
    strategy_dir="$DIST_DIR/$slug"

    FILES=$(echo "$RESPONSE" | jq -r --arg s "$strategy" '.result.moduleFiles[$s] | keys[]')

    while IFS= read -r filepath; do
      content=$(echo "$RESPONSE" | jq -r --arg s "$strategy" --arg f "$filepath" '.result.moduleFiles[$s][$f]')
      full_path="$strategy_dir/$filepath"
      mkdir -p "$(dirname "$full_path")"
      printf '%s' "$content" > "$full_path"
      echo "  $full_path"
    done <<< "$FILES"

  done <<< "$STRATEGIES"

else
  # Python fallback (no jq)
  echo "$RESPONSE" | python3 -c "
import sys, json, os

dist_dir = sys.argv[1]
data = json.load(sys.stdin)
module_files = data.get('result', {}).get('moduleFiles', {})

for strategy, files in module_files.items():
    import re
    slug = strategy.lower().replace('+', ' ').strip()
    slug = re.sub(r'\s+', '-', slug)
    slug = re.sub(r'[^a-z0-9-]', '', slug)
    slug = re.sub(r'-{2,}', '-', slug)
    slug = slug.strip('-')
    strategy_dir = os.path.join(dist_dir, slug)

    for filepath, content in files.items():
        full_path = os.path.join(strategy_dir, filepath)
        os.makedirs(os.path.dirname(os.path.abspath(full_path)), exist_ok=True)
        with open(full_path, 'w') as f:
            f.write(content)
        print(f'  {full_path}')
" "$DIST_DIR"
fi

echo ""
echo "Done. Check $DIST_DIR/ for your distribution strategy files."

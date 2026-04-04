/**
 * Module file retrieval from the bundled manifest.
 *
 * The manifest is generated at build time by scripts/bundle-modules.ts
 * and contains all files from ~/distribution-toolkit/modules/ as JSON strings.
 */

import type { AuditStrategy } from './types.js'

// Loaded at module init — this is a static JSON file bundled at build time
// eslint-disable-next-line @typescript-eslint/no-require-imports
const manifest = require('../modules-manifest.json') as Record<string, Record<string, string>>

// Strategy name → module directory slug mapping
const STRATEGY_TO_MODULE: Record<string, string> = {
  'MCP Distribution': '01-mcp-distribution',
  'Programmatic SEO': '02-programmatic-seo',
  'Free Tool Funnel': '03-free-tool-funnel',
  'AEO + Schema': '04-aeo-schema',
  'Viral Artifacts': '05-viral-artifacts',
  'Newsletter Acquisition': '06-newsletter-acquisition',
  'Content Repurposing': '07-content-repurposing',
}

/**
 * Get all files for a single module by slug.
 * Returns null if the module is not found in the manifest.
 */
export function getModuleFiles(moduleSlug: string): Record<string, string> | null {
  return manifest[moduleSlug] ?? null
}

/**
 * Get module files for a set of audit strategy recommendations.
 * Maps each strategy name → module slug → files.
 *
 * Returns: { strategyName: { filePath: content } }
 */
export function getModulesForStrategies(
  strategies: AuditStrategy[]
): Record<string, Record<string, string>> {
  const result: Record<string, Record<string, string>> = {}

  for (const strategy of strategies) {
    const slug = STRATEGY_TO_MODULE[strategy.strategy] ?? strategy.module
    const files = getModuleFiles(slug)
    if (files) {
      result[strategy.strategy] = files
    }
  }

  return result
}

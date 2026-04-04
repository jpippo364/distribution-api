/**
 * bundle-modules.ts
 *
 * Reads all text files from ~/distribution-toolkit/modules/ recursively and
 * outputs them as a JSON manifest at src/modules-manifest.json.
 *
 * Structure: Record<moduleSlug, Record<relativeFilePath, fileContent>>
 *
 * Run: bun scripts/bundle-modules.ts
 */

import { readdir, readFile, writeFile, mkdir } from 'fs/promises'
import { join, relative, extname } from 'path'
import { existsSync } from 'fs'
import { homedir } from 'os'

const MODULES_DIR = join(homedir(), 'distribution-toolkit', 'modules')
// Always run from project root (bun scripts/bundle-modules.ts)
const OUTPUT_PATH = join(process.cwd(), 'src', 'modules-manifest.json')
const OUTPUT_DIR = join(process.cwd(), 'src')

// Text file extensions to include
const TEXT_EXTENSIONS = new Set([
  '.ts', '.tsx', '.js', '.mjs', '.cjs',
  '.json', '.md', '.css',
  '.yaml', '.yml',
  '.html', '.sql', '.csv',
])

// Directories to skip
const SKIP_DIRS = new Set(['node_modules', '.git', '.next', 'dist', 'build', '__pycache__'])

// Files to skip
const SKIP_FILES = new Set(['.gitkeep', '.DS_Store'])

async function getTextFiles(dir: string): Promise<string[]> {
  const results: string[] = []

  async function walk(current: string) {
    let entries: Awaited<ReturnType<typeof readdir>>
    try {
      entries = await readdir(current, { withFileTypes: true })
    } catch {
      return
    }

    for (const entry of entries) {
      const fullPath = join(current, entry.name)

      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name)) {
          await walk(fullPath)
        }
        continue
      }

      if (SKIP_FILES.has(entry.name)) continue

      const ext = extname(entry.name).toLowerCase()
      // Skip lock files
      if (entry.name.endsWith('.lock') || entry.name.endsWith('-lock.json')) continue
      // Skip binary-like files
      if (!TEXT_EXTENSIONS.has(ext)) continue

      results.push(fullPath)
    }
  }

  await walk(dir)
  return results
}

async function main() {
  if (!existsSync(MODULES_DIR)) {
    console.error(`Modules directory not found: ${MODULES_DIR}`)
    process.exit(1)
  }

  // List top-level module directories
  const moduleDirs = (await readdir(MODULES_DIR, { withFileTypes: true }))
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort()

  const manifest: Record<string, Record<string, string>> = {}
  let totalFiles = 0

  for (const moduleSlug of moduleDirs) {
    const moduleDir = join(MODULES_DIR, moduleSlug)
    const files = await getTextFiles(moduleDir)

    manifest[moduleSlug] = {}

    for (const filePath of files) {
      const relPath = relative(moduleDir, filePath)
      try {
        const content = await readFile(filePath, 'utf-8')
        manifest[moduleSlug][relPath] = content
        totalFiles++
      } catch {
        // Skip unreadable files silently
      }
    }
  }

  // Ensure output directory exists
  if (!existsSync(OUTPUT_DIR)) {
    await mkdir(OUTPUT_DIR, { recursive: true })
  }

  await writeFile(OUTPUT_PATH, JSON.stringify(manifest, null, 2), 'utf-8')

  console.log(`Bundled ${totalFiles} files from ${moduleDirs.length} modules`)
  console.log(`Output: ${OUTPUT_PATH}`)
}

main().catch((err) => {
  console.error('Bundle failed:', err)
  process.exit(1)
})

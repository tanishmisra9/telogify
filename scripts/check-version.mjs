// The version rule (README "Versioning"): frontend/package.json is the release number, frontend/src/lib/changelog.ts
// records it, backend/pyproject.toml matches it, and shipped code never changes without a new one.
// Usage, from the repo root: node scripts/check-version.mjs [<base>]   (base defaults to origin/main)
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { CHANGELOG } from '../frontend/src/lib/changelog.ts'

const SHIPPED = [
  'frontend/src', 'frontend/public', 'frontend/index.html', 'frontend/package-lock.json', 'frontend/vercel.json',
  'frontend/vite.config.ts', 'backend/telogify', 'backend/alembic', 'backend/requirements.txt',
  'backend/railway.toml', 'backend/railway.cron.toml',
  ':(exclude,glob)**/*.md', ':(exclude,glob)**/*.test.ts', ':(exclude,glob)**/*.test.tsx',
]
const PACKAGE = 'frontend/package.json'
const PYPROJECT = 'backend/pyproject.toml'

const git = (...args) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
const pyVersion = (text) => /^version\s*=\s*"([^"]+)"/m.exec(text)?.[1]
const { version } = JSON.parse(readFileSync(PACKAGE, 'utf8'))
const errors = []

if (CHANGELOG[0].version !== version) {
  errors.push(`${PACKAGE} is ${version} but the top of frontend/src/lib/changelog.ts is ${CHANGELOG[0].version}.`)
}
const backend = pyVersion(readFileSync(PYPROJECT, 'utf8'))
if (backend !== version) errors.push(`${PYPROJECT} is ${backend} but ${PACKAGE} is ${version}.`)

const num = (v) => {
  // The optional fourth part is a small tweak (1.12.2.1).
  const m = /^(\d+)\.(\d+)\.(\d+)(?:\.([1-9]\d*))?$/.exec(v)
  if (!m) errors.push(`"${v}" is not a major.minor.patch or major.minor.patch.tweak version.`)
  return m ? Number(m[1]) * 1e12 + Number(m[2]) * 1e8 + Number(m[3]) * 1e4 + Number(m[4] ?? 0) : 0
}
CHANGELOG.forEach((release, i) => {
  num(release.version)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(release.date)) errors.push(`${release.version}: date must be YYYY-MM-DD.`)
  if (!release.changes.length) errors.push(`${release.version}: no changes listed.`)
  if (release.changes.some((c) => c.includes('\u2014'))) errors.push(`${release.version}: no em dashes.`)
  const older = CHANGELOG[i + 1]
  if (!older) return
  if (num(release.version) <= num(older.version)) errors.push(`${release.version} must be higher than ${older.version}.`)
  if (release.date < older.date) errors.push(`${release.version} is dated before ${older.version}.`)
})

const base = process.argv[2] || 'origin/main'
// Diff from where this branch left `base` (three-dot), so main's own newer commits never count as this branch's.
let from = base
try {
  from = git('merge-base', base, 'HEAD')
} catch {}
let oldVersion
try {
  oldVersion = JSON.parse(git('show', `${from}:${PACKAGE}`)).version
} catch {
  console.log(`No base commit "${base}" (new branch or first push): skipping the bump check.`)
}
if (oldVersion !== undefined) {
  const changed = [
    git('diff', '--name-only', from, '--', ...SHIPPED),
    git('ls-files', '--others', '--exclude-standard', '--', ...SHIPPED),
  ].filter(Boolean).join('\n')
  if (changed && num(version) <= num(oldVersion)) {
    errors.push(`Shipped code changed since ${base} but the version is still ${version}. Bump it:\n${changed}`)
  }
}

if (errors.length) {
  console.error(errors.join('\n'))
  process.exit(1)
}
console.log(`Version ${version} OK.`)

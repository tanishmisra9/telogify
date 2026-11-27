// Pure text for an exported chart image: its filename and its footer lines.

/** "São Paulo Grand Prix" -> "sao-paulo-grand-prix". */
export function slug(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

/** telogify-2026-british-grand-prix-pace-spread-constructors.png; empty parts are skipped. */
export function exportFilename(parts: (string | null | undefined)[]): string {
  return ['telogify', ...parts].map((p) => slug(p ?? '')).filter(Boolean).join('-') + '.png'
}

/** Footer lines under the card: where it is from and what view it shows, then an optional reading note. */
export function footerLines(source: string, name: string, view?: string, note?: string): string[] {
  const head = [source, name, view].filter((p) => p && p.trim()).join(' · ')
  return note ? [head, note] : [head]
}

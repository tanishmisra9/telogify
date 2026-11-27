import { snapdom } from '@zumer/snapdom'

// Snapshot of one `[data-export-card]` as a PNG: the card as it is on screen (theme, tab, isolated teams, zoom window),
// minus every `[data-export="omit"]` node, on page-coloured paper with an optional title above and a source footer
// below. This module is only ever loaded through a dynamic import (ExportButton), so snapdom stays out of the main chunk.

const SCALE = 2 // fixed, not devicePixelRatio, so a phone and a laptop export the same pixel density
const PAD = 32 // paper around the card, wide enough for its 4px hard shadow
const FOOT_GAP = 20
const LINE_H = 20
const BRAND = 'telogify.com'

// The capture is taken from an OFFSCREEN COPY of the card, never the card itself. snapdom sizes its output from the
// element's live box, so dropping nodes inside its own clone left a blank band where the captions were; and widening the
// live card (for a chart that scrolls sideways) re-laid out every chart and flashed the page. The copy has the omitted
// nodes removed and, when something inside scrolls sideways, is widened so the whole chart shows, not the slice in view.
// A scroller marked `data-export-keep-scroll` (a zoomed by-round chart) keeps its window instead, scrollbar hidden; an
// svg marked `data-export-grow` (a by-round chart's round labels, drawn outside its scroller) is widened with the copy.
function stage(card: HTMLElement): { copy: HTMLElement; dispose: () => void } {
  const copy = card.cloneNode(true) as HTMLElement
  const live = [...card.querySelectorAll<HTMLElement>('*')]
  const copies = [...copy.querySelectorAll<HTMLElement>('*')]
  let extra = 0
  const keepScroll: [HTMLElement, number, number][] = []
  live.forEach((el, i) => {
    if (el.scrollLeft || el.scrollTop) keepScroll.push([copies[i], el.scrollLeft, el.scrollTop])
    if (el.scrollWidth - el.clientWidth < 2 || el.closest('[data-export-keep-scroll], [data-export="omit"]')) return
    const o = getComputedStyle(el).overflowX
    if (o === 'auto' || o === 'scroll') extra = Math.max(extra, el.scrollWidth - el.clientWidth)
  })
  copy.querySelectorAll('[data-export="omit"]').forEach((n) => n.remove())
  // A kept window must not print its scrollbar; a strip drawn outside a scroller grows with it.
  copy.querySelectorAll<HTMLElement>('[data-export-keep-scroll]').forEach((el) => (el.style.overflow = 'hidden'))
  // labels drawn outside a widened scroller carry its live scroll offset as a transform (ZoomChartFrame.sync): drop it
  copy.querySelectorAll('[data-export-unscroll]').forEach((g) => g.removeAttribute('transform'))
  copy.querySelectorAll('svg[data-export-grow]').forEach((svg) => {
    svg.setAttribute('width', String(Number(svg.getAttribute('width')) + extra))
  })
  copy.style.width = `${card.getBoundingClientRect().width + extra}px`
  copy.style.maxWidth = 'none'
  copy.style.margin = '0'
  const host = document.createElement('div')
  host.setAttribute('aria-hidden', 'true')
  host.style.cssText = 'position:absolute;left:-100000px;top:0;pointer-events:none'
  host.append(copy)
  document.body.append(host)
  // cloneNode drops scroll positions; a widened scroller has nothing left to scroll, so this only restores kept windows
  for (const [el, x, y] of keepScroll) {
    el.scrollLeft = x
    el.scrollTop = y
  }
  return { copy, dispose: () => host.remove() }
}

function cssVar(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim()
}

// Greedy word wrap to `max` px.
function wrap(ctx: CanvasRenderingContext2D, text: string, max: number): string[] {
  const out: string[] = []
  let line = ''
  for (const word of text.split(' ')) {
    const next = line ? `${line} ${word}` : word
    if (line && ctx.measureText(next).width > max) {
      out.push(line)
      line = word
    } else line = next
  }
  if (line) out.push(line)
  return out
}

export async function exportCard(card: HTMLElement, opts: { filename: string; title?: string; lines: string[] }) {
  await document.fonts.ready
  const { copy, dispose } = stage(card)
  let shot: HTMLCanvasElement
  try {
    const result = await snapdom(copy, { outerShadows: true, embedFonts: true, scale: SCALE, dpr: 1 })
    shot = await result.toCanvas()
  } finally {
    dispose()
  }

  const ink = cssVar('--color-ink')
  const muted = cssVar('--color-muted')
  const display = cssVar('--font-display')
  const sans = cssVar('--font-sans')
  const fontOf = (i: number) => `${i === 0 ? 500 : 400} 14px ${sans}`
  const brandFont = `500 14px ${sans}`

  // Footer layout, measured before the canvas is sized: wrapped to the card's width, with the site name on the first
  // line's right when it fits there and on a line of its own when it does not (a phone-width card).
  const cardW = shot.width / SCALE
  const cardH = shot.height / SCALE
  const measure = document.createElement('canvas').getContext('2d')
  if (!measure) throw new Error('No 2D canvas context')
  measure.font = brandFont
  const brandW = measure.measureText(BRAND).width
  const rows: { text: string; font: string; color: string }[] = []
  opts.lines.forEach((line, i) => {
    measure.font = fontOf(i)
    for (const text of wrap(measure, line, cardW)) rows.push({ text, font: fontOf(i), color: i === 0 ? ink : muted })
  })
  measure.font = rows[0]?.font ?? brandFont
  const brandBeside = rows.length > 0 && measure.measureText(rows[0].text).width + 24 + brandW <= cardW
  const footRows = rows.length + (brandBeside ? 0 : 1)

  const titleH = opts.title ? 56 : 0
  const footH = FOOT_GAP + footRows * LINE_H
  const w = shot.width + PAD * 2 * SCALE
  const h = shot.height + (PAD * 2 + titleH + footH) * SCALE
  const out = document.createElement('canvas')
  out.width = w
  out.height = h
  const ctx = out.getContext('2d')
  if (!ctx) throw new Error('No 2D canvas context')
  ctx.scale(SCALE, SCALE)
  ctx.fillStyle = getComputedStyle(document.body).backgroundColor
  ctx.fillRect(0, 0, w, h)
  if (opts.title) {
    ctx.fillStyle = ink
    ctx.font = `600 36px ${display}`
    ctx.fillText(opts.title, PAD, PAD + 36)
  }
  ctx.drawImage(shot, PAD, PAD + titleH, cardW, cardH)

  const baseline = (row: number) => PAD + titleH + cardH + FOOT_GAP + 14 + row * LINE_H
  rows.forEach((r, i) => {
    ctx.fillStyle = r.color
    ctx.font = r.font
    ctx.fillText(r.text, PAD, baseline(i))
  })
  ctx.fillStyle = muted
  ctx.font = brandFont
  ctx.textAlign = 'right'
  ctx.fillText(BRAND, PAD + cardW, baseline(brandBeside ? 0 : rows.length))

  const blob = await new Promise<Blob | null>((r) => out.toBlob(r, 'image/png'))
  if (!blob) throw new Error('PNG encoding failed')
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = opts.filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

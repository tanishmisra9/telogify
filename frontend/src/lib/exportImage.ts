import { snapdom } from '@zumer/snapdom'
import {
  FRAME_FOOT_GAP,
  FRAME_H,
  FRAME_LINE_H,
  FRAME_MARGIN,
  FRAME_SCALE,
  FRAME_TITLE_H,
  FRAME_W,
  captureScale,
  footHeight,
  frameLayout,
  reflowWidth,
} from '@/lib/exportFrame'
import type { ExportAspect, ExportFormat } from '@/lib/exportPrefs'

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
function stage(card: HTMLElement, style?: string): { copy: HTMLElement; dispose: () => void } {
  const copy = card.cloneNode(true) as HTMLElement
  // A 16:9 reflow hides the live card and takes it out of the flow: the copy gets the card's own style back.
  if (style !== undefined) copy.style.cssText = style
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

// A tab switch or a width change starts a ~0.6s draw-in / morph (ExportButton waits the same SETTLE_MS for clicks).
const SETTLE_MS = 700
const nextFrame = () => new Promise<void>((r) => requestAnimationFrame(() => r()))
const settle = async () => {
  await nextFrame()
  await nextFrame()
  await new Promise((r) => setTimeout(r, SETTLE_MS))
}

/** The card's height without the nodes the export drops (captions, controls). */
function keptHeight(card: HTMLElement): number {
  const omitted = [...card.querySelectorAll<HTMLElement>('[data-export="omit"]')]
    .filter((n) => !n.parentElement?.closest('[data-export="omit"]'))
    .reduce((sum, n) => sum + n.getBoundingClientRect().height, 0)
  return card.getBoundingClientRect().height - omitted
}

// 16:9 only. A wide strip (Best sectors, Gap by round) keeps its height at any width, so it only fills a 16:9 frame when
// it is LAID OUT narrower; a clone cannot do that (its SVGs carry the measured width), so the LIVE card is narrowed,
// its charts re-measure, and stage() copies that. This is the one deliberate exception to "never resize the live card".
// Nothing else may move: a placeholder inserted right after the card holds its exact box (size and margins) and shows a
// "Preparing" cover, while the card itself leaves the flow (absolute, so it stays at its static position) and is hidden
// (a card that grows taller when narrower must not paint over what follows). Pinning the parent's height was tried and
// failed: a card's parent can be a whole section (Trends' Deployment ranking), so its sibling cards moved 20px.
// Returns the card's original inline style (stage() gives it back to the copy) and the undo.
async function reflowForFrame(card: HTMLElement, titleH: number, footH: number): Promise<{ style?: string; undo: () => void }> {
  const box = card.getBoundingClientRect()
  let w = reflowWidth(box.width, keptHeight(card), titleH, footH)
  if (w === box.width) return { undo: () => {} }
  const style = card.style.cssText
  const cs = getComputedStyle(card)
  const scrollY = window.scrollY
  const hold = document.createElement('div')
  hold.setAttribute('aria-hidden', 'true')
  hold.className = 'relative flex items-center justify-center rounded-panel bg-bg font-display text-lg text-muted'
  hold.style.cssText = `height:${box.height}px;width:${box.width}px;max-width:100%;margin:${cs.marginTop} ${cs.marginRight} ${cs.marginBottom} ${cs.marginLeft}`
  hold.textContent = 'Preparing 16:9 image…'
  card.after(hold)
  const undo = () => {
    card.style.cssText = style
    hold.remove()
    if (window.scrollY !== scrollY) window.scrollTo(window.scrollX, scrollY)
  }
  try {
    card.style.position = 'absolute'
    card.style.visibility = 'hidden'
    card.style.maxWidth = 'none'
    card.style.width = `${w}px`
    await settle()
    // One correction for a card whose height moved with its width (a table that wraps taller when narrower).
    const again = reflowWidth(box.width, keptHeight(card), titleH, footH)
    if (Math.abs(again - w) / w > 0.05) {
      w = again
      card.style.width = `${w}px`
      await settle()
    }
  } catch (e) {
    undo()
    throw e
  }
  return { style, undo }
}

type FootRow = { text: string; font: string; color: string }

// Footer rows wrapped to `width`, with the site name beside the first line when it fits there and on its own line
// when it does not (a phone-width card). `size` is the type size (14 on the card image, 22 on a 16:9 frame).
function footRows(lines: string[], width: number, size: number, colors: { ink: string; muted: string; sans: string }) {
  const measure = document.createElement('canvas').getContext('2d')
  if (!measure) throw new Error('No 2D canvas context')
  const fontOf = (i: number) => `${i === 0 ? 500 : 400} ${size}px ${colors.sans}`
  const brandFont = `500 ${size}px ${colors.sans}`
  measure.font = brandFont
  const brandW = measure.measureText(BRAND).width
  const rows: FootRow[] = []
  lines.forEach((line, i) => {
    measure.font = fontOf(i)
    for (const text of wrap(measure, line, width)) rows.push({ text, font: fontOf(i), color: i === 0 ? colors.ink : colors.muted })
  })
  measure.font = rows[0]?.font ?? brandFont
  const brandBeside = rows.length > 0 && measure.measureText(rows[0].text).width + 24 + brandW <= width
  return { rows, brandBeside, brandFont, count: rows.length + (brandBeside ? 0 : 1) }
}

function drawFoot(
  ctx: CanvasRenderingContext2D,
  foot: ReturnType<typeof footRows>,
  x: number,
  width: number,
  baseline: (row: number) => number,
  muted: string,
) {
  foot.rows.forEach((r, i) => {
    ctx.fillStyle = r.color
    ctx.font = r.font
    ctx.fillText(r.text, x, baseline(i))
  })
  ctx.fillStyle = muted
  ctx.font = foot.brandFont
  ctx.textAlign = 'right'
  ctx.fillText(BRAND, x + width, baseline(foot.brandBeside ? 0 : foot.rows.length))
  ctx.textAlign = 'left'
}

export async function exportCard(
  card: HTMLElement,
  opts: { filename: string; title?: string; lines: string[]; format?: ExportFormat; aspect?: ExportAspect },
) {
  await document.fonts.ready
  const frame = opts.aspect === '16x9'
  const colors = { ink: cssVar('--color-ink'), muted: cssVar('--color-muted'), sans: cssVar('--font-sans') }
  const display = cssVar('--font-display')
  const paper = getComputedStyle(document.body).backgroundColor
  const titleF = frame && opts.title ? FRAME_TITLE_H : 0

  let out: HTMLCanvasElement
  const { style, undo } = frame ? await reflowForFrame(card, titleF, footHeight(opts.lines.length + 1)) : { style: undefined, undo: () => {} }
  try {
    const { copy, dispose } = stage(card, style)
    let shot: HTMLCanvasElement
    let layout: ReturnType<typeof frameLayout> | null = null
    let foot: ReturnType<typeof footRows> | null = null
    try {
      let scale = SCALE
      if (frame) {
        const r = copy.getBoundingClientRect()
        // Footer rows depend on the drawn width, which depends on the footer's height: two passes settle it.
        foot = footRows(opts.lines, FRAME_W - 2 * FRAME_MARGIN, 22, colors)
        layout = frameLayout(r.width, r.height, titleF, footHeight(foot.count))
        foot = footRows(opts.lines, layout.w, 22, colors)
        layout = frameLayout(r.width, r.height, titleF, footHeight(foot.count))
        scale = captureScale(layout.scale, SCALE)
      }
      const result = await snapdom(copy, { outerShadows: true, embedFonts: true, scale, dpr: 1 })
      shot = await result.toCanvas()
    } finally {
      dispose()
    }

    if (frame && layout && foot) {
      out = document.createElement('canvas')
      out.width = FRAME_W * FRAME_SCALE
      out.height = FRAME_H * FRAME_SCALE
      const ctx = out.getContext('2d')
      if (!ctx) throw new Error('No 2D canvas context')
      ctx.scale(FRAME_SCALE, FRAME_SCALE)
      ctx.fillStyle = paper
      ctx.fillRect(0, 0, FRAME_W, FRAME_H)
      if (opts.title) {
        ctx.fillStyle = colors.ink
        ctx.font = `600 52px ${display}`
        ctx.fillText(opts.title, layout.x, layout.blockTop + 52)
      }
      ctx.drawImage(shot, layout.x, layout.y, layout.w, layout.h)
      // The footer spans the card's own width, as on the card image: a narrow (tall) card wraps it, never overhangs it.
      const top = layout.y + layout.h + FRAME_FOOT_GAP
      drawFoot(ctx, foot, layout.x, layout.w, (row) => top + 22 + row * FRAME_LINE_H, colors.muted)
    } else {
      // Card shape: the original export, unchanged.
      const cardW = shot.width / SCALE
      const cardH = shot.height / SCALE
      const cardFoot = footRows(opts.lines, cardW, 14, colors)
      const titleH = opts.title ? 56 : 0
      const footH = FOOT_GAP + cardFoot.count * LINE_H
      out = document.createElement('canvas')
      out.width = shot.width + PAD * 2 * SCALE
      out.height = shot.height + (PAD * 2 + titleH + footH) * SCALE
      const ctx = out.getContext('2d')
      if (!ctx) throw new Error('No 2D canvas context')
      ctx.scale(SCALE, SCALE)
      ctx.fillStyle = paper
      ctx.fillRect(0, 0, out.width, out.height)
      if (opts.title) {
        ctx.fillStyle = colors.ink
        ctx.font = `600 36px ${display}`
        ctx.fillText(opts.title, PAD, PAD + 36)
      }
      ctx.drawImage(shot, PAD, PAD + titleH, cardW, cardH)
      drawFoot(ctx, cardFoot, PAD, cardW, (row) => PAD + titleH + cardH + FOOT_GAP + 14 + row * LINE_H, colors.muted)
    }
  } finally {
    undo()
  }

  const type = opts.format === 'jpeg' ? 'image/jpeg' : 'image/png'
  const blob = await new Promise<Blob | null>((r) => out.toBlob(r, type, 0.92))
  if (!blob) throw new Error('Image encoding failed')
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = opts.filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

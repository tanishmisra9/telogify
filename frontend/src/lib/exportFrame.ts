// Pure maths for the 16:9 export (lib/exportImage): which width to lay a card out at so it fills a 16:9 frame, where it
// is drawn inside the 3840x2160 output, and how sharply to capture it. Frame units are CSS px of a 1920x1080 frame,
// written out at 2x.

export const FRAME_W = 1920
export const FRAME_H = 1080
export const FRAME_SCALE = 2 // 3840x2160 out: drops into a 4K or 1080p timeline
export const FRAME_MARGIN = 72
export const FRAME_TITLE_H = 76 // a Trends card's drawn title (52px display type) and its gap
export const FRAME_FOOT_GAP = 28
export const FRAME_LINE_H = 32 // 22px footer type
// Narrowest layout the reflow will use: keeps every card's desktop layout (md+). Measured on the live site, strips at
// a 752px card already read about 1.9:1 (Best sectors 752x392), so a card rarely needs to go this narrow.
export const MIN_REFLOW_W = 640

const INNER_W = FRAME_W - 2 * FRAME_MARGIN
const INNER_H = FRAME_H - 2 * FRAME_MARGIN

export const footHeight = (rows: number) => (rows > 0 ? FRAME_FOOT_GAP + rows * FRAME_LINE_H : 0)

/** The card shape (width / height) that exactly fills the frame's room once the title and footer have theirs. */
export function cardAspect(titleH: number, footH: number): number {
  return INNER_W / (INNER_H - titleH - footH)
}

/**
 * The width to lay a card out at so it fills the frame, for a card whose height barely changes with its width (the
 * strips). Never wider than the card is now (a table gets no shorter when widened, and a wider card would overflow the
 * page), never narrower than MIN_REFLOW_W, and `current` itself when the change would be under 5% (not worth a reflow).
 */
export function reflowWidth(current: number, cardH: number, titleH: number, footH: number): number {
  const fit = Math.round(cardH * cardAspect(titleH, footH))
  const w = Math.max(MIN_REFLOW_W, fit)
  return w >= current * 0.95 ? current : w // also the never-widen rule: any wider fit keeps `current`
}

export interface FrameLayout {
  x: number // the card's drawn rect, frame px
  y: number
  w: number
  h: number
  scale: number // card px -> frame px
  blockTop: number // where the title (if any) starts
}

/** The card scaled to fit the frame's room, with title above and footer below, the whole block centred. */
export function frameLayout(cardW: number, cardH: number, titleH: number, footH: number): FrameLayout {
  const scale = Math.min(INNER_W / cardW, (INNER_H - titleH - footH) / cardH)
  const w = cardW * scale
  const h = cardH * scale
  const blockTop = FRAME_MARGIN + (INNER_H - (titleH + h + footH)) / 2
  return { x: FRAME_MARGIN + (INNER_W - w) / 2, y: blockTop + titleH, w, h, scale, blockTop }
}

/** Capture scale for snapdom: at least the frame's own pixel density at the drawn size, so the card is never upscaled. */
export function captureScale(layoutScale: number, base = 2): number {
  return Math.max(base, layoutScale * FRAME_SCALE)
}

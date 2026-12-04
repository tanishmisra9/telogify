import { useState, type ReactNode } from 'react'
import { AnimatePresence, m } from 'framer-motion'
import { Link } from 'react-router-dom'
import { BlurSwap } from '@/components/BlurSwap'
import { Tooltip } from '@/components/Tooltip'
import { emphasize, bindMetricSpaces } from '@/lib/emphasize'
import { expandTransition } from '@/lib/motion'
import type { InsightItem } from '@/lib/api'

// Hand-rolled to match the codebase's icon convention (no lucide-react dependency installed):
// Lucide's own "copy" and "check" glyphs, redrawn as plain stroke SVG.
function CopyIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <rect width="14" height="14" x="8" y="8" rx="2" ry="2" />
      <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />
    </svg>
  )
}
function CheckIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M20 6 9 17l-5-5" />
    </svg>
  )
}

// The insight is the shareable unit of the product; this is the one affordance to grab it as
// plain text. `contextLabel` (event name) is folded into the copied text itself -- not just
// shown on-page -- so a pasted insight is still self-contained once it's left the app.
function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false)

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      // ponytail: clipboard write only fails on a permission/context issue we can't recover
      // from here (no fallback UI); silently no-op rather than throw.
    }
  }

  return (
    <Tooltip label={copied ? 'Copied' : 'Copy insight'}>
      <button
        type="button"
        onClick={handleCopy}
        aria-label={copied ? 'Copied insight to clipboard' : 'Copy insight to clipboard'}
        // -m-3.5 + p-3.5 grows the tap target to a real 44px square (matches ThemeToggle's h-11
        // w-11) without shifting the visible icon's position in the header row.
        // rounded-full turns that square into a circular hover/active highlight behind the icon.
        className="-m-3.5 mt-[-6px] flex shrink-0 cursor-pointer items-center justify-center rounded-full p-3.5 text-muted transition-colors hover:bg-accent/10 hover:text-accent-text active:bg-accent/20"
      >
        {copied ? <CheckIcon /> : <CopyIcon />}
      </button>
    </Tooltip>
  )
}

// Shared with the invisible sizing copies of a cycling card, which must wrap exactly like the real one.
const KICKER = 'kicker mb-4 text-sm! text-accent-text'
const HEADING = 'font-display text-[1.5625rem] font-semibold leading-[1.05] tracking-tight sm:text-[1.875rem] lg:text-[2.5rem]'
const BODY = 'mt-4 max-w-[68ch] text-[17px] leading-relaxed text-ink'
const SPLIT_GRID = 'items-start lg:grid-cols-[5fr_7fr] lg:gap-x-12'
const SLOT_SPLIT = 'items-center lg:items-start'

export function Insight({
  item,
  showSlot = true,
  collapsible = false,
  defaultOpen = true,
  contextLabel,
  kicker,
  tintColor,
  accentColor,
  href,
  swapKey,
  split = false,
  sizers = [],
}: {
  item: InsightItem
  showSlot?: boolean
  collapsible?: boolean
  // Initial open/closed state when collapsible; only matters if collapsible is true.
  defaultOpen?: boolean
  // Race weekend the insight belongs to (e.g. "British Grand Prix"), prefixed onto the copied
  // text so it still identifies itself once pasted somewhere without the page around it.
  contextLabel?: string
  // Optional label line rendered inside the card, above the heading ("Latest verdict · ..."),
  // so a standalone card can carry its own context within the panel. A plain string renders
  // the default accent-red kicker; pass markup (e.g. a manufacturer name in its own color
  // plus a neutral customer-team list) when one uniform color doesn't fit the content.
  kicker?: ReactNode
  // Optional background wash (e.g. teamColorWithAlpha(team, 0.09)), overriding .glass's plain
  // surface color. Undefined preserves the default neutral panel used everywhere else.
  tintColor?: string
  // Optional full-strength color for the big slot number, overriding the default site accent
  // red (e.g. resolveTeamColor(team), so the number carries team identity too).
  accentColor?: string
  // Optional route (e.g. `/weekends/2026/12`) that makes the whole card clickable. Rendered as
  // a stretched link (an absolutely-positioned <Link> under the content, inset-0) rather than
  // wrapping the card in an <a>, since the CopyButton inside is a real nested <button> and an
  // <a> containing interactive content is invalid HTML / confusing to screen readers.
  href?: string
  // Set when one card cycles through insights: its text blurs into the next while the card itself stays.
  swapKey?: string
  // A wide standalone card: from lg the heading sits left and the explanation right, so a readable line length
  // doesn't leave the text bunched on one side. Only for cards without a slot number.
  split?: boolean
  // With `swapKey`: every insight (and its kicker) the card can cycle to, so it is as tall as the longest one.
  sizers?: { item: InsightItem; kicker: ReactNode }[]
}) {
  const [open, setOpen] = useState(defaultOpen)
  const titleId = `insight-${item.slot}-title`
  const toggle = () => setOpen((o) => !o)
  // href + collapsible together (only LiveInsight, so far) can't both use a full-card
  // absolutely-positioned stretched link UNDER a full-card toggle <button>: which one wins a
  // given tap is a z-index/stacking-context question, and at least one WebKit build resolves it
  // opposite to Chromium for part of the card (confirmed: Chromium sends every tap to the link,
  // an iPhone sent taps on the upper portion to the toggle instead). Side-step the ambiguity
  // instead of fighting it across engines: when both are set, the heading itself becomes the
  // real (non-absolute, in-flow) link -- unambiguous in any browser -- and the rest of the card
  // stays toggle-only, no stretched link at all.
  const headingText = bindMetricSpaces(item.header)
  const heading = (
    <h3 id={titleId} className={HEADING}>
      {href && collapsible ? (
        <Link
          to={href}
          // Same accent hover recipe as the footer's Mirco credit link: a rectangular
          // background glow, not a text-bound shadow -- the -mx/-my cancel the box's own
          // padding so it doesn't shift surrounding layout.
          //
          // No highlight at all on touch. Tailwind v4 already gates `hover:` behind
          // (hover: hover), but NOT `active:` -- hence the explicit query there, plus killing
          // iOS's own tap flash, which would otherwise still paint over the wrapped box.
          className="-mx-2 -my-1 inline-block rounded-panel px-2 py-1 text-ink transition-colors [-webkit-tap-highlight-color:transparent] hover:bg-accent/10 hover:text-accent-text [@media(hover:hover)]:active:bg-accent/20"
          onClick={(e) => e.stopPropagation()}
        >
          {headingText}
        </Link>
      ) : collapsible ? (
        // The disclosure control itself. No onClick: its click (or Enter/Space) bubbles to the card's
        // own handler below, so the card toggles exactly once whether you hit the heading or the card.
        <Tooltip className="relative block" align="start" label={open ? 'Fold the explanation away' : 'Read the full explanation'}>
          <button type="button" aria-expanded={open} className="cursor-pointer text-left">
            {headingText}
          </button>
        </Tooltip>
      ) : (
        headingText
      )}
    </h3>
  )
  const copyText = `${contextLabel ? `${contextLabel}: ` : ''}${item.header}\n\n${item.explanation_web}`

  // Kicker + number + heading-row + body, all inside one clickable region when collapsible: a
  // reader clicking anywhere in the visually "clickable-looking" top of the card (not just the
  // heading text) gets the same toggle.
  //
  // Grid, not flex, for the number/heading/body relationship: the number sits in row 1 only
  // (shared with just the heading row), vertically centered against that row's own height via
  // align-items, which the browser computes fresh from row 1's actual content alone -- row 2
  // (body) never enters into it. That makes the number's position structurally constant across
  // collapse state, so nothing needs to flip alignment (and jump) when body's height animates;
  // a state-dependent items-center/items-start swap was tried first and caused exactly that
  // jump, since the class swap is instant while the height transition isn't. Column 1's width
  // is real grid auto-sizing (the number's actual rendered width), not a guessed padding value,
  // so body still lines up under the heading with no per-font-metrics arithmetic.
  // On a phone the numeral sits on its own row above the heading: beside it, it squeezed the body into a ~180px
  // column (one insight ran to ~22 lines). From sm it moves back beside the heading.
  const gridCols = showSlot
    ? `grid-cols-1 sm:grid-cols-[auto_1fr] sm:gap-x-5 ${split ? 'lg:grid-cols-[auto_5fr_7fr] lg:gap-x-10' : ''}`
    : 'grid-cols-1'
  // Wide split layout: the explanation sits beside the heading, in the last column.
  const bodyBeside = !split ? '' : showSlot ? 'lg:col-start-3 lg:row-start-1' : 'lg:col-start-2 lg:row-start-1'
  const contentCol = showSlot ? 'col-start-1 sm:col-start-2' : 'col-start-1'
  // Copy is a real interactive element inside the clickable card, so its click must not also bubble into
  // the card's toggle. There is deliberately no chevron: the card's whole upper region is already
  // the toggle and reads as clickable, so a separate affordance was only eating the heading's
  // width (its glyph plus the gap holding it off the copy icon), forcing the header to wrap
  // more than it needed to and look vertically cramped on a phone. `aria-expanded` on the
  // heading button announces collapse state to assistive tech.
  const buttonGroup = (
    <div className="flex shrink-0 items-start">
      <span onClick={(e) => e.stopPropagation()}>
        <CopyButton text={copyText} />
      </span>
    </div>
  )
  const content = (
    <>
      {kicker && <p className={KICKER}>{kicker}</p>}
      <div className={`grid ${!split ? 'items-center' : showSlot ? SLOT_SPLIT : SPLIT_GRID} ${gridCols}`}>
        {showSlot && (
          <span
            className="col-start-1 row-start-1 mb-3 font-display text-[2.7rem] font-semibold leading-none sm:mb-0 sm:text-[4.05rem]"
            style={{ color: accentColor ?? 'var(--color-accent-text)' }}
            aria-hidden
          >
            {String(item.slot).padStart(2, '0')}
          </span>
        )}
        {/* With justify-between, `gap` is a hard minimum flexbox enforces by shrinking/wrapping
            the heading before it lets the two items get closer, so it is pure width taken off the
            header. 40px was sized against a two-icon cluster (copy + chevron); with the chevron
            gone a single 16px glyph does not need that much, and on a phone it was forcing extra
            wraps. 24px still clears the copy button's own tap target, which -m-3 extends 12px
            past the visible glyph, so heading text can never reach the invisible hit box.
            Without a slot number, there's no rank digit to line the button row up against, so
            the buttons move out of the heading's row entirely (see the absolutely-positioned
            copy of buttonGroup below) and the heading gets the row to itself. */}
        <div className={`${contentCol} ${showSlot ? 'row-start-2 sm:row-start-1' : 'row-start-1'} flex min-w-0 items-start ${showSlot ? 'justify-between gap-6' : ''}`}>
          {heading}
          {showSlot && buttonGroup}
        </div>
        <AnimatePresence initial={false}>
          {(!collapsible || open) && (
            <m.div
              initial={collapsible ? { height: 0, opacity: 0 } : false}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={expandTransition}
              className={`${contentCol} overflow-hidden ${bodyBeside}`}
            >
              <p className={`${BODY} ${split ? 'lg:mt-0' : ''}`}>
                {emphasize(item.explanation_web)}
              </p>
            </m.div>
          )}
        </AnimatePresence>
        {/* A visible cue on a closed card; the heading button is the control, and the click bubbles to the card. */}
        {collapsible && !open && (
          <p aria-hidden className={`${contentCol} mt-3 text-sm text-ink underline underline-offset-4 ${bodyBeside}`}>Read why</p>
        )}
      </div>
    </>
  )

  return (
    <article
      className="glass lift relative rounded-panel p-5 sm:p-6"
      style={tintColor ? { backgroundColor: tintColor } : undefined}
      aria-labelledby={titleId}
    >
      {href && !collapsible && (
        <Link
          to={href}
          aria-label={item.header}
          // Stretched link: fills the whole card so it's clickable anywhere, sitting below
          // (z-0) the copy button's own z-10 so that button keeps intercepting its own clicks
          // rather than the click falling through to this link underneath it. Not rendered when
          // collapsible is also set -- see `heading`'s own comment for why that combination
          // uses a real in-flow link on the heading text instead of this stretched overlay.
          className="absolute inset-0 z-0 rounded-panel"
        />
      )}
      {/* Pinned to the card's own top-right corner (not the heading's row): without a slot
          number there's no rank digit for the button row to line up against, so it reads
          better as a corner affordance on the card itself than floating beside wherever the
          heading happens to sit. */}
      {!showSlot && (
        <div className="absolute right-5 top-5 z-10 sm:right-6 sm:top-6">{buttonGroup}</div>
      )}
      {collapsible ? (
        // A plain div, not a <button>: the card holds the copy button and, with href, a heading link, and
        // interactive content inside a <button> is invalid HTML (React warned on every insight card). The
        // keyboard toggle is the heading button above; a card whose heading is a link gets a focus-only one.
        <div onClick={toggle} className="block w-full cursor-pointer text-left">
          {content}
          {href && (
            <Tooltip align="start" label={open ? 'Fold the card back to its headline' : 'Open the full text under the headline'}>
              <button
                type="button"
                aria-expanded={open}
                className="sr-only text-sm text-muted underline underline-offset-4 focus-visible:not-sr-only focus-visible:mt-4 focus-visible:inline-block"
              >
                {open ? 'Hide the explanation' : 'Show the explanation'}
              </button>
            </Tooltip>
          )}
        </div>
      ) : swapKey ? (
        <BlurSwap
          k={swapKey}
          // Invisible copies in the same markup and classes as `content`, without its links or ids.
          sizers={sizers.map((s) => (
            <>
              <p className={KICKER}>{s.kicker}</p>
              <div className={`grid ${split ? SPLIT_GRID : ''} grid-cols-1`}>
                <div className={`min-w-0 ${HEADING}`}>{bindMetricSpaces(s.item.header)}</div>
                <p className={`${BODY} ${split ? 'lg:col-start-2 lg:row-start-1 lg:mt-0' : ''}`}>
                  {emphasize(s.item.explanation_web)}
                </p>
              </div>
            </>
          ))}
        >
          {content}
        </BlurSwap>
      ) : (
        content
      )}
    </article>
  )
}

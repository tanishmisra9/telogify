import { Link } from 'react-router-dom'
import { BlurFade } from '@/components/BlurFade'
import { Tooltip } from '@/components/Tooltip'
import { useAppSettled, useApi, type WeekendSummary } from '@/lib/api'

// Hand-rolled to match the codebase's icon convention (no lucide-react dependency installed).
function InstagramIcon() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <rect width="20" height="20" x="2" y="2" rx="5" ry="5" />
      <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
      <line x1="17.5" x2="17.51" y1="6.5" y2="6.5" />
    </svg>
  )
}

// App-wide footer: gives every page a bottom instead of stopping after its content. Text only --
// the noise-resolving-to-signal waveform mark that used to run edge-to-edge below this was
// removed; everything here stays inside the site's usual max-w-[1312px] px-6 container.
export function Footer() {
  // Same "current season" derivation as SeasonRedirect/SeasonStats (max year among ingested
  // weekends), not a hardcoded year -- omit the season clause entirely rather than show a stale
  // or blank one before this resolves.
  const { data: weekends } = useApi<WeekendSummary[]>('/weekends')
  const years = (weekends ?? []).map((w) => w.year)
  const year = years.length > 0 ? Math.max(...years) : null

  // Hidden entirely until the app has settled (see useAppSettled: debounced, not a raw pending
  // count, so it survives a page's fetches landing in separate waves without flickering visible
  // in the gaps between them). Can't sit mid-page during a slow load and then jump to the bottom
  // once the real content lands -- it only ever appears once, already at its final position.
  // Reveals with the same blur-fade as everything else rather than popping in.
  const settled = useAppSettled()
  if (!settled) return null

  return (
    <BlurFade>
    {/* Closing accent rule mirrors the ink rule above: same 1.5px weight, same edge-to-edge run
        (the footer element is full-bleed; only its inner container is max-w capped). Gives the
        page a deliberate bottom edge now that the waveform that used to close it out is gone.
        Deepened off --color-accent rather than hardcoding a red, so it still tracks the palette;
        mixed toward --color-shadow specifically because that token is dark in BOTH themes (ink
        is near-white at night, so mixing with it would lighten this at night, not darken it).
        80/20 is a deliberate landing point: full accent read too bright against the ink rule
        above it, 62% went muddy. */}
    {/* py-10 on the footer itself rather than pt-8 on the inner container + pb-10 here: the text
        was sitting 32px below the ink rule but 40px above the accent rule, so it read as
        bottom-heavy between the two. One symmetric value centres it. */}
    <footer className="mt-24 mb-10 border-t-[1.5px] border-b-[1.5px] border-t-ink border-b-[color-mix(in_oklch,var(--color-accent)_80%,var(--color-shadow)_20%)] py-10">
      <div className="mx-auto max-w-[1312px] px-6">
        {/* Two stacks with one shared gap so the vertical rhythm is even on both sides: the
            copyright sits directly under the FastF1 line, and on mobile (DOM order) it still
            reads as the footer's actual final line. */}
        <div className="flex flex-col gap-1.5 sm:flex-row sm:items-start sm:justify-between sm:gap-6">
          <div className="flex flex-col gap-1.5">
            <p className="text-sm text-muted">
              <span className="text-ink">Mirco Bartolozzi</span>{' '}
              <Tooltip label="Instagram account">
                {/* Only the icon (it stands for the "@") and the handle are the link, so the hover, the line and the
                    tooltip all sit there (owner, 2026-12-04). The line is drawn because text-decoration skips the icon.
                    -mx/-my offset the padding that keeps the tap area. Keep punctuation off the link's end: one WebKit
                    build breaks the line at the wrapper's edge, stranding it on the next line. */}
                <a
                  href="https://www.instagram.com/fdataanalysis/"
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="fdataanalysis on Instagram"
                  className="group -mx-1 -my-1 inline-flex px-1 py-1 text-ink transition-colors hover:text-accent-text"
                >
                  <span className="relative inline-flex items-center gap-0.5 after:absolute after:inset-x-0 after:bottom-0 after:h-px after:bg-current after:opacity-0 after:transition-opacity group-hover:after:opacity-100">
                    <InstagramIcon />
                    {/* self-baseline: otherwise the icon sets the link's baseline and lifts it off the line. */}
                    <span className="self-baseline">fdataanalysis</span>
                  </span>
                </a>
              </Tooltip>{' '}
              inspired the clean-air filtering, fuel correction model and ERS depletion signal.
            </p>
            <p className="text-sm text-muted">Every figure is computed from official timing and car data. Inferred values are labelled.</p>
          </div>
          <div className="flex shrink-0 flex-col gap-1.5 sm:items-end sm:text-right">
            <p className="text-sm text-muted">Timing data via FastF1{year != null ? `, ${year} season` : ''}</p>
            <p className="text-sm text-muted">© {new Date().getFullYear()} Tanish Misra</p>
            <p className="text-sm text-muted">
              <Tooltip label="What changed in each version">
                <Link to="/changelog" className="num relative text-ink underline-offset-4 before:absolute before:-inset-x-2 before:-inset-y-3 before:content-[''] transition-colors hover:text-accent-text hover:underline">
                  v{__APP_VERSION__}
                </Link>
              </Tooltip>
            </p>
          </div>
        </div>
      </div>
    </footer>
    </BlurFade>
  )
}

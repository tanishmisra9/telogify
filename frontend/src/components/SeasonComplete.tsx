import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { BlurFade } from '@/components/BlurFade'
import { Insight } from '@/components/Insight'
import { Tooltip } from '@/components/Tooltip'
import { useAppSettled, useApi, type LatestInsight, type SeasonConstructorRow, type SeasonSnapshot, type SeasonWrap } from '@/lib/api'
import { emptyBag, nextFromBag, type Bag } from '@/lib/shuffleBag'
import { seasonFigures } from '@/lib/seasonStatus'
import { BUTTON_BOX } from '@/lib/button'
import { resolveTeamColor } from '@/lib/teamColors'

// The home page once the newest season is over (GET /season/{y}/wrap `progress.complete`): these replace the
// "so far" stats and the Latest insight card until a round of the next season is ingested.

// The gap to the leader, the same rebasing as the Trends ranking (`overall_gap_s` is not zero for the leader itself).
function leaderGap(c: SeasonConstructorRow, leader: SeasonConstructorRow): string {
  if (c === leader) return 'Leader'
  if (c.overall_gap_s == null || leader.overall_gap_s == null) return 'No gap recorded'
  return `+${(c.overall_gap_s - leader.overall_gap_s).toFixed(3)} s a lap behind`
}

export function SeasonCompletePanel({ wrap }: { wrap: SeasonWrap }) {
  const season = useApi<SeasonSnapshot>(`/season/${wrap.year}`)
  const top = (season.data?.constructors ?? []).filter((c) => c.overall_rank != null).slice(0, 3)
  // Mounted at once and revealed on settled, like SeasonStats: gating the MOUNT on settled looped, because this
  // component's own fetch un-settles the app, which unmounted it, and the remount fetched again.
  const settled = useAppSettled()
  if (!settled) return null
  return (
    <BlurFade delay={0.12}>
      <section className="mt-24 sm:mt-32">
        <div className="glass rounded-panel p-8 sm:p-12">
          <p className="kicker text-sm! text-accent-text">{wrap.year} season complete</p>
          <h2 className="mt-4 font-display text-[2.025rem] leading-tight tracking-tight sm:text-[2.7rem]">
            Here&apos;s how much data we looked at.
          </h2>
          <dl className="mt-8 grid grid-cols-1 gap-x-8 gap-y-6 sm:grid-cols-2 lg:grid-cols-3">
            {seasonFigures(wrap).map((f) => (
              <div key={f.label}>
                <dt className="sr-only">{f.label}</dt>
                <dd className="num whitespace-nowrap text-4xl leading-none tracking-tight text-accent-text sm:text-5xl">
                  {f.value}
                </dd>
                <dd className="mt-2 text-xs uppercase tracking-[0.15em] text-muted sm:text-sm">{f.label}</dd>
              </div>
            ))}
          </dl>
          {top.length > 0 && (
            <div className="mt-12 border-t border-border pt-8">
              <h3 className="font-display text-2xl tracking-tight">Final pace ranking</h3>
              <p className="mt-1 max-w-[60ch] text-sm text-muted">
                Race and qualifying pace combined (60/40), with recent rounds counting more.
              </p>
              {/* Same three columns as the figures above; the team colour is the rule on top, with the name in text. */}
              <ol className="mt-6 grid gap-x-8 gap-y-5 sm:grid-cols-3">
                {top.map((c) => (
                  <li
                    key={c.constructor}
                    className="flex items-baseline gap-4 border-t-4 pt-3"
                    style={{ borderTopColor: resolveTeamColor(c.constructor) }}
                  >
                    <span className="num text-3xl leading-none text-ink sm:text-4xl">{c.overall_rank}</span>
                    <span className="min-w-0">
                      <span className="block font-display text-xl leading-tight text-ink">{c.constructor}</span>
                      <span className="mt-1 block text-sm text-muted">{leaderGap(c, top[0])}</span>
                    </span>
                  </li>
                ))}
              </ol>
            </div>
          )}
          <Link
            to={`/trends/${wrap.year}`}
            className="kicker mt-6 inline-flex min-h-11 items-center text-ink underline underline-offset-4 transition-colors hover:text-accent-text"
          >
            See the full {wrap.year} trends
          </Link>
          <div className="mt-8 flex flex-col items-start gap-4 border-t border-border pt-8 sm:flex-row sm:items-center sm:justify-between">
            <p className="font-display text-2xl tracking-tight">Get the first {wrap.year + 1} race in your inbox.</p>
            <Tooltip label="Go to the email signup" align="end">
              <Link to="/subscribe" className={`${BUTTON_BOX} min-h-11 shrink-0 bg-surface px-5 text-xl`}>
                Subscribe
              </Link>
            </Tooltip>
          </div>
        </div>
      </section>
    </BlurFade>
  )
}

const SHUFFLE_EVERY_MS = 4000

const SHUFFLE_BUTTON =
  'lift inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-panel border-[1.5px] border-ink bg-surface px-5 font-display text-lg text-ink shadow-[3px_3px_0_var(--color-shadow)]'

// Off-season stand-in for "Latest insight": a random race insight from any weekend of the finished season, blurring
// into the next every SHUFFLE_EVERY_MS (no repeat until every insight has shown, `lib/shuffleBag`). Pauses while
// the card is hovered or keyboard-focused, and on its Pause button (WCAG 2.2.2); reduced motion drops the blur.
export function SeasonInsightShuffle({ year }: { year: number }) {
  const { data } = useApi<LatestInsight[]>(`/season/${year}/insights`)
  const settled = useAppSettled()
  const [bag, setBag] = useState<Bag>(emptyBag)
  // Two flags: the pointer leaving must not restart the rotation under a keyboard reader still inside the card.
  const [hovered, setHovered] = useState(false)
  const [focused, setFocused] = useState(false)
  const held = hovered || focused
  const [paused, setPaused] = useState(false)
  const items = data ?? []
  const key = (i: LatestInsight) => `${i.round}-${i.slot}`
  const ids = items.map(key)
  const current = items.find((i) => key(i) === bag.last)

  const kicker = (i: LatestInsight) => (
    <>
      <span className="block">From the {year} season</span>
      <span className="block text-muted">
        Round {i.round}, {i.event_name}
      </span>
    </>
  )

  const advance = () => setBag((b) => nextFromBag(ids, b)?.bag ?? b)
  useEffect(() => {
    if (ids.length > 0 && bag.last == null) advance()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ids.length])
  useEffect(() => {
    if (held || paused || ids.length < 2) return
    const t = setTimeout(advance, SHUFFLE_EVERY_MS)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bag.last, held, paused, ids.length])

  if (!settled || !current) return null
  return (
    <BlurFade delay={0.06}>
      <section
        className="mt-24 sm:mt-32"
        aria-roledescription="carousel"
        aria-label={`Insights from the ${year} season`}
      >
        {/* Holds only while the card itself is hovered or reached by keyboard: a clicked button keeps focus, and
            counting that stopped the rotation for good after one press of Another. */}
        <div
          onMouseEnter={() => setHovered(true)}
          onMouseLeave={() => setHovered(false)}
          onFocus={(e) => e.target.matches(':focus-visible') && setFocused(true)}
          onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setFocused(false)}
        >
          <Insight
            item={current}
            swapKey={key(current)}
            showSlot={false}
            split
            contextLabel={current.event_name}
            kicker={kicker(current)}
            sizers={items.map((i) => ({ item: i, kicker: kicker(i) }))}
            href={`/weekends/${current.year}/${current.round}`}
          />
        </div>
        {ids.length > 1 && (
          // Outlined buttons, spaced apart: as two small muted words they read as one caption.
          <div className="mt-5 flex gap-4">
            <Tooltip label="Show a different insight">
              <button type="button" onClick={advance} className={`${SHUFFLE_BUTTON} min-w-28`}>
                Another
              </button>
            </Tooltip>
            <Tooltip label={paused ? 'Start changing insights again' : 'Stop the insights changing'}>
              <button
                type="button"
                onClick={() => setPaused((p) => !p)}
                aria-label={paused ? 'Resume' : 'Pause'}
                className={SHUFFLE_BUTTON}
              >
                {/* Play triangle while paused, two bars while running. */}
                <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
                  <path d={paused ? 'M7 4v16l13-8z' : 'M6 4h4v16H6zM14 4h4v16h-4z'} />
                </svg>
              </button>
            </Tooltip>
          </div>
        )}
      </section>
    </BlurFade>
  )
}

import { AnimatePresence, m, useReducedMotion } from 'framer-motion'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { BlurFade } from '@/components/BlurFade'
import { Insight } from '@/components/Insight'
import { TeamMark } from '@/components/TeamMark'
import { useAppSettled, useApi, type LatestInsight, type SeasonSnapshot, type SeasonWrap } from '@/lib/api'
import { emptyBag, nextFromBag, type Bag } from '@/lib/shuffleBag'
import { seasonFigures } from '@/lib/seasonStatus'

// The home page once the newest season is over (GET /season/{y}/wrap `progress.complete`): these replace the
// "so far" stats and the Latest verdict card until a round of the next season is ingested.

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
          <p className="kicker text-sm! text-accent">Season complete · {wrap.year}</p>
          <h2 className="mt-4 font-display text-[2.025rem] leading-tight tracking-tight sm:text-[2.7rem]">
            Here&apos;s how much data we looked at.
          </h2>
          <dl className="mt-8 grid grid-cols-1 gap-x-8 gap-y-6 sm:grid-cols-2 lg:grid-cols-3">
            {seasonFigures(wrap).map((f) => (
              <div key={f.label}>
                <dt className="sr-only">{f.label}</dt>
                <dd className="num whitespace-nowrap text-4xl leading-none tracking-tight text-ink sm:text-5xl">
                  {f.value}
                </dd>
                <dd className="mt-2 text-xs uppercase tracking-[0.15em] text-muted sm:text-sm">{f.label}</dd>
              </div>
            ))}
          </dl>
          <div className="mt-10 flex flex-col gap-4 border-t border-border pt-6 sm:flex-row sm:items-center sm:justify-between">
            {top.length > 0 && (
              <p className="flex flex-wrap items-center gap-x-5 gap-y-2">
                <span className="kicker text-muted">Final pace ranking</span>
                {top.map((c) => (
                  <span key={c.constructor} className="inline-flex items-center gap-2">
                    <span className="num text-muted">{c.overall_rank}</span>
                    <TeamMark team={c.constructor} />
                  </span>
                ))}
              </p>
            )}
            <Link
              to={`/trends/${wrap.year}`}
              className="kicker inline-flex min-h-11 items-center text-ink underline-offset-4 transition-colors hover:text-accent hover:underline"
            >
              See the full {wrap.year} trends →
            </Link>
          </div>
        </div>
      </section>
    </BlurFade>
  )
}

const SHUFFLE_EVERY_MS = 9000

// Off-season stand-in for "Latest verdict": a random race insight from any weekend of the finished season, blurring
// into the next every SHUFFLE_EVERY_MS (no repeat until every insight has shown, `lib/shuffleBag`). Pauses while
// hovered or focused, and on its Pause button (WCAG 2.2.2); reduced motion keeps the swap but drops blur and slide.
export function SeasonInsightShuffle({ year }: { year: number }) {
  const { data } = useApi<LatestInsight[]>(`/season/${year}/insights`)
  const settled = useAppSettled()
  const reduce = useReducedMotion()
  const [bag, setBag] = useState<Bag>(emptyBag)
  const [held, setHeld] = useState(false)
  const [paused, setPaused] = useState(false)
  const items = data ?? []
  const key = (i: LatestInsight) => `${i.round}-${i.slot}`
  const ids = items.map(key)
  const current = items.find((i) => key(i) === bag.last)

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
  const motionIn = reduce ? { opacity: 1 } : { opacity: 1, filter: 'blur(0px)', y: 0, transitionEnd: { filter: 'none' } }
  const motionOut = reduce ? { opacity: 0 } : { opacity: 0, filter: 'blur(10px)', y: 10 }
  return (
    <BlurFade delay={0.06}>
      <section
        className="mt-24 sm:mt-32"
        aria-roledescription="carousel"
        aria-label={`Insights from the ${year} season`}
        onMouseEnter={() => setHeld(true)}
        onMouseLeave={() => setHeld(false)}
        onFocus={() => setHeld(true)}
        onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setHeld(false)}
      >
        <AnimatePresence mode="wait" initial={false}>
          <m.div key={key(current)} initial={motionOut} animate={motionIn} exit={motionOut} transition={{ duration: 0.4 }}>
            <Insight
              item={current}
              showSlot={false}
              contextLabel={current.event_name}
              kicker={
                <>
                  <span className="block">From the {year} season</span>
                  <span className="block text-muted">
                    Round {current.round} · {current.event_name}
                  </span>
                </>
              }
              href={`/weekends/${current.year}/${current.round}`}
            />
          </m.div>
        </AnimatePresence>
        <p className="mt-3 flex flex-wrap items-center gap-x-4 text-xs text-muted">
          <span>Every figure traced to official timing data. Nothing estimated.</span>
          {ids.length > 1 && (
            <span className="flex gap-x-3">
              <button type="button" onClick={advance} className="min-h-11 underline-offset-4 hover:text-accent hover:underline">
                Another insight
              </button>
              <button
                type="button"
                onClick={() => setPaused((p) => !p)}
                aria-pressed={paused}
                className="min-h-11 underline-offset-4 hover:text-accent hover:underline"
              >
                {paused ? 'Resume' : 'Pause'}
              </button>
            </span>
          )}
        </p>
      </section>
    </BlurFade>
  )
}

import { Link } from 'react-router-dom'
import { BlurFade } from '@/components/BlurFade'
import { Countdown } from '@/components/Countdown'
import { Insight } from '@/components/Insight'
import { SeasonCompletePanel, SeasonInsightShuffle } from '@/components/SeasonComplete'
import { SeasonStats } from '@/components/SeasonStats'
import { Tooltip } from '@/components/Tooltip'
import { useAppSettled, useApi, type LatestInsight, type SeasonWrap, type WeekendSummary } from '@/lib/api'
import { BUTTON_CHOICE } from '@/lib/button'
import { useIsMobile } from '@/lib/useIsMobile'

// Four buttons of one shape, only Browse filled so the fold still has a first choice. Two by two on a phone, one row
// from sm.
const CTA = [
  { to: '/weekends', text: 'Browse', hint: 'See every analysed race weekend', fill: 'bg-accent text-accent-ink' },
  { to: '/subscribe', text: 'Subscribe', hint: 'Get the weekly digest in your inbox', fill: 'bg-surface text-ink' },
  { to: '/trends', text: 'Trends', hint: 'See how teams compare across the season', fill: 'bg-surface text-ink' },
  { to: '/how-it-works', text: 'How it works', hint: 'See where every figure comes from', fill: 'bg-surface text-ink' },
]

function CTAs() {
  return (
    <div className="grid grid-cols-2 gap-4 sm:flex sm:flex-wrap">
      {CTA.map((c) => (
        <Tooltip key={c.to} label={c.hint} className="relative flex">
          <Link to={c.to} className={`${BUTTON_CHOICE} ${c.fill}`}>
            {c.text}
          </Link>
        </Tooltip>
      ))}
    </div>
  )
}

// The proof: the strongest insight from the most recent weekend, in the exact component and
// voice the weekend page uses. Renders nothing until it has real data, so it never ships broken.
//
// Fetches immediately on mount regardless of `settled` (this request is one of the ones
// useAppSettled() itself waits on); the reveal waits for settled so this doesn't pop in crisp
// ahead of -- or independently of -- Countdown above it. (Previously had no BlurFade at all, on
// the theory that BlurFade's mount reveal "doesn't fire reliably" for content gated behind an
// async fetch -- disproved by LoadingSwap successfully doing exactly that; the real cause was a
// BlurFade mounted *before* the gate, animating to completion while its child rendered null.
// Mounting BlurFade only once both `data` and `settled` are true avoids that shape entirely.)
function LiveInsight() {
  const { data, loading } = useApi<LatestInsight>('/insights/latest')
  const isMobile = useIsMobile()
  const settled = useAppSettled()
  if (loading || !data || !settled) return null
  return (
    <BlurFade delay={0.06}>
      <section className="mt-24 sm:mt-32">
        <Insight
          item={data}
          showSlot={false}
          split
          collapsible
          defaultOpen={!isMobile}
          contextLabel={data.event_name}
          kicker={
            // Two lines, not one "Latest verdict · Event Name" string: showSlot={false} puts the
            // copy/collapse buttons in an absolutely-positioned top-right corner overlay (see
            // Insight.tsx), and a long combined line ran wide enough to pass underneath them.
            <>
              <span className="block">Latest verdict</span>
              <span className="block text-muted">{data.event_name}</span>
            </>
          }
          href={`/weekends/${data.year}/${data.round}`}
        />
      </section>
    </BlurFade>
  )
}

export function Landing() {
  // Newest season with an ingested weekend, the same rule as SeasonStats and SeasonRedirect. Once its final round has
  // raced, a shuffle of that season's insights and the Season complete panel replace the live card and the "so far" stats.
  const weekends = useApi<WeekendSummary[]>('/weekends')
  const years = (weekends.data ?? []).map((w) => w.year)
  const year = years.length > 0 ? Math.max(...years) : null
  const wrap = useApi<SeasonWrap>(year != null ? `/season/${year}/wrap` : null)
  const decided = !!wrap.data || !!wrap.error || (!!weekends.data && year == null) || !!weekends.error
  const complete = wrap.data?.progress.complete ? wrap.data : null
  return (
    <main className="mx-auto max-w-[1312px] px-6 py-20 sm:py-28">
      <section>
        <BlurFade>
          <h1 className="font-display text-6xl leading-[1.04] tracking-tight sm:text-7xl xl:text-8xl">
            Every weekend,
            <br />
            cut the <span className="text-accent-text">noise</span>.
          </h1>
        </BlurFade>

        <BlurFade delay={0.08}>
          <p className="mt-8 max-w-2xl font-display text-3xl leading-tight tracking-tight text-ink sm:text-4xl">
            The result tells you who won. The number tells you why.
          </p>
        </BlurFade>

        <BlurFade delay={0.14}>
          <div className="mt-10">
            <CTAs />
          </div>
        </BlurFade>
      </section>

      <Countdown />

      {decided && (complete ? <SeasonInsightShuffle year={complete.year} /> : <LiveInsight />)}

      {decided && (complete ? <SeasonCompletePanel wrap={complete} /> : <SeasonStats />)}
    </main>
  )
}

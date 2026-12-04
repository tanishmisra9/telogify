import { Analytics } from '@vercel/analytics/react'
import { Tooltip } from '@/components/Tooltip'
import { LazyMotion, MotionConfig, domAnimation } from 'framer-motion'
import { lazy, Suspense, useEffect } from 'react'
import { BrowserRouter, Navigate, Route, Routes, useLocation, useParams } from 'react-router-dom'
import { Footer } from '@/components/Footer'
import { Nav } from '@/components/Nav'
import { usePendingWhileMounted } from '@/lib/api'
import { Landing } from '@/pages/Landing'

function LegacySeasonRedirect() {
  return <Navigate to={`/trends/${useParams().year}`} replace />
}

// Landing stays eager (the primary route needs instant first paint); every other page,
// including their SVG chart components, only loads once actually navigated to.
const NotFoundPage = lazy(() => import('@/pages/NotFoundPage').then((m) => ({ default: m.NotFoundPage })))
const Weekends = lazy(() => import('@/pages/Weekends').then((m) => ({ default: m.Weekends })))
const WeekendPage = lazy(() => import('@/pages/WeekendPage').then((m) => ({ default: m.WeekendPage })))
const HowItWorksPage = lazy(() => import('@/pages/HowItWorksPage').then((m) => ({ default: m.HowItWorksPage })))
const SeasonPage = lazy(() => import('@/pages/SeasonPage').then((m) => ({ default: m.SeasonPage })))
const SubscribePage = lazy(() => import('@/pages/SubscribePage').then((m) => ({ default: m.SubscribePage })))
const VerifyPage = lazy(() => import('@/pages/VerifyPage').then((m) => ({ default: m.VerifyPage })))
const SeasonReportPage = lazy(() => import('@/pages/SeasonReportPage').then((m) => ({ default: m.SeasonReportPage })))
const ChangelogPage = lazy(() => import('@/pages/ChangelogPage').then((m) => ({ default: m.ChangelogPage })))
const UnsubscribePage = lazy(() => import('@/pages/UnsubscribePage').then((m) => ({ default: m.UnsubscribePage })))

// Route changes keep the previous scroll offset by default; reset to the top so a weekend
// clicked from partway down the list opens at its heading, not mid-page.
function ScrollToTop() {
  const { pathname } = useLocation()
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [pathname])
  return null
}

// Suspense fallback for the lazy route chunks below. Renders nothing (chunks are tiny and
// same-origin, so a visible placeholder would only flash) but counts as pending for as long as
// it's mounted, via the same counter useApi's fetches use. Without this, a page's data can
// finish loading (useAppSettled() flips true) while its route chunk is still downloading behind
// a `fallback={null}`, letting the footer/back-to-top settle in before the page itself has even
// painted.
function RouteChunkGate() {
  usePendingWhileMounted()
  return null
}

// LazyMotion + the slim `m` components load only the DOM animation feature set
// (~4.6kb vs ~34kb for full `motion`); we use no layout/drag animations.
export default function App() {
  return (
    // reducedMotion="user": framer's JS springs ignore the CSS reduced-motion kill switch (SectionNav's 650ms spring ran
    // anyway); this drops transform and layout motion app-wide when the visitor asks for less.
    <MotionConfig reducedMotion="user">
    <LazyMotion features={domAnimation}>
      <BrowserRouter>
        <ScrollToTop />
        {/* Min-height flex column so short pages still push the footer to the viewport bottom. */}
        <div className="flex min-h-dvh flex-col">
          {/* Skip link: the nav and, on the weekend page, the section rail come before the content. */}
          <Tooltip label="Jump past the navigation to the page" align="start" className="fixed left-4 top-4 z-[60] inline-flex">
            <a
              href="#content"
              className="sr-only rounded-panel border-[1.5px] border-ink bg-surface px-4 py-2 text-ink focus:not-sr-only"
            >
              Skip to content
            </a>
          </Tooltip>
          <Nav />
          <div id="content" tabIndex={-1} className="flex-1 outline-none">
            <Suspense fallback={<RouteChunkGate />}>
              <Routes>
                <Route path="/" element={<Landing />} />
                <Route path="/weekends" element={<Weekends />} />
                <Route path="/weekends/:year/:round" element={<WeekendPage />} />
                <Route path="/trends" element={<SeasonPage />} />
                <Route path="/trends/:year" element={<SeasonPage />} />
                <Route path="/trends/:year/report" element={<SeasonReportPage />} />
                {/* The page was /season before it was renamed: keep old links working. */}
                <Route path="/season" element={<Navigate to="/trends" replace />} />
                <Route path="/season/:year" element={<LegacySeasonRedirect />} />
                <Route path="/how-it-works" element={<HowItWorksPage />} />
                <Route path="/subscribe" element={<SubscribePage />} />
                {/* Nav highlights by pathname.startsWith, so /subscribe/verify keeps the
                    Subscribe tab active. /unsubscribe matches no nav entry, which is right. */}
                <Route path="/subscribe/verify" element={<VerifyPage />} />
                <Route path="/unsubscribe" element={<UnsubscribePage />} />
                <Route path="/changelog" element={<ChangelogPage />} />
                <Route path="*" element={<NotFoundPage />} />
              </Routes>
            </Suspense>
          </div>
          <Footer />
        </div>
        <Analytics />
      </BrowserRouter>
    </LazyMotion>
    </MotionConfig>
  )
}

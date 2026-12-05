import { useEffect, useRef, useState } from 'react'
import { useTitle } from '@/lib/useTitle'
import { useSearchParams } from 'react-router-dom'
import { LoadingSwap } from '@/components/LoadingSwap'
import { CheckingPlaceholder, StatusButton, StatusContent, StatusLink, StatusShell } from '@/components/StatusPage'
import { apiPost, useCurrentWeekendPath, useNextSeasonYear } from '@/lib/api'

type Result = 'checking' | 'confirmed' | 'expired' | 'invalid' | 'error'

export function VerifyPage() {
  useTitle('Confirm your email')
  const [params] = useSearchParams()
  const token = params.get('t') ?? ''
  const [result, setResult] = useState<Result>('checking')
  // React 19 StrictMode invokes effects twice in dev. The token is single-use, so a second POST
  // would confirm on the first call and report "invalid" on the second, which is exactly the
  // state a real reader must never be shown.
  const sent = useRef(false)
  const latestWeekendPath = useCurrentWeekendPath()
  const nextYear = useNextSeasonYear()

  useEffect(() => {
    if (sent.current) return
    sent.current = true

    if (!token) {
      setResult('invalid')
      return
    }
    // Confirmation is a POST, so a mail scanner following the link with a GET cannot opt anyone
    // in on the reader's behalf.
    apiPost<{ status: Result }>('/subscribe/verify', { token })
      .then((res) => setResult(res.status))
      .catch(() => setResult('error'))
  }, [token])

  let content: React.ReactNode = null

  if (result === 'confirmed') {
    content = (
      <StatusContent
        marker="Confirmed"
        heading="You are on the grid."
        actions={
          <>
            <StatusLink to={latestWeekendPath} variant="primary" hint="Open this race weekend, or the last one raced">
              See the latest weekend
            </StatusLink>
            <StatusLink to="/" hint="Back to the home page">Go home</StatusLink>
          </>
        }
      >
        Three insights land in your inbox after every race weekend, built from the session telemetry rather than the
        broadcast.
        {nextYear && ` The next one is the first race of ${nextYear}.`}
      </StatusContent>
    )
  } else if (result === 'expired') {
    content = (
      <StatusContent
        marker="Link expired"
        heading="That link timed out."
        actions={
          <StatusLink to="/subscribe" variant="primary" hint="Return to the signup form">
            Try again
          </StatusLink>
        }
      >
        Confirmation links are good for 24 hours. Enter your address again and we will send a
        fresh one.
      </StatusContent>
    )
  } else if (result === 'error') {
    content = (
      <StatusContent
        marker="Error"
        heading="Something went wrong."
        actions={
          <>
            <StatusButton onClick={() => window.location.reload()} hint="Reload and try this link again">
              Try again
            </StatusButton>
            <StatusLink to="/subscribe" hint="Enter your email again">
              Back to signup
            </StatusLink>
          </>
        }
      >
        We could not confirm your address just now. Try the link again in a moment.
      </StatusContent>
    )
  } else if (result !== 'checking') {
    // 'checking' falls through with content still null; LoadingSwap shows the placeholder
    // instead and never renders `content` while loading.
    content = (
      <StatusContent
        marker="Invalid link"
        heading="That link does not check out."
        actions={
          <StatusLink to="/subscribe" variant="primary" hint="Enter your email again">
            Back to signup
          </StatusLink>
        }
      >
        This link has already been used or isn&apos;t valid. If you confirmed with it before, you&apos;re subscribed and
        there is nothing else to do. If not, sign up again.
      </StatusContent>
    )
  }

  return (
    <StatusShell>
      <LoadingSwap
        loading={result === 'checking'}
        placeholder={<CheckingPlaceholder heading="Confirming your seat." />}
      >
        {content}
      </LoadingSwap>
    </StatusShell>
  )
}

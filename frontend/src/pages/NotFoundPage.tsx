import { StatusContent, StatusLink, StatusShell } from '@/components/StatusPage'
import { useTitle } from '@/lib/useTitle'

export function NotFoundPage() {
  useTitle('Page not found')
  return (
    <StatusShell>
      <StatusContent
        marker="404"
        heading="This page didn't finish the race."
        actions={
          <>
            <StatusLink to="/weekends" variant="primary" hint="See every race weekend">
              Browse weekends
            </StatusLink>
            <StatusLink to="/" hint="Back to the home page">
              Go home
            </StatusLink>
          </>
        }
      >
        There&apos;s nothing at this grid slot. It may have retired, or never even started.
      </StatusContent>
    </StatusShell>
  )
}

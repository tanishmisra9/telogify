import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useTitle } from '@/lib/useTitle'
import { BackHomeButton } from '@/components/BackHomeButton'
import { BlurFade } from '@/components/BlurFade'
import { Insight } from '@/components/Insight'
import { Tooltip } from '@/components/Tooltip'
import { apiPost, useApi, type LatestInsight, useNextSeasonYear } from '@/lib/api'
import { BUTTON_BOX } from '@/lib/button'
import { loadRecaptcha, recaptchaEnabled, recaptchaToken } from '@/lib/recaptcha'

type Status = 'idle' | 'submitting' | 'done' | 'invalid' | 'throttled' | 'captcha' | 'error'

const ERROR_COPY: Partial<Record<Status, string>> = {
  invalid: 'That address does not look right. Check it and try again.',
  throttled: 'Too many requests for now. Check your inbox and spam for a link already sent, or try again in an hour.',
  captcha: "Our spam check couldn't run. Turn off content blockers for this page, reload and try again.",
  error: 'Something went wrong at our end. Try again in a moment.',
}

// What the email is made of, shown before asking for the address.
function Example() {
  const { data } = useApi<LatestInsight>('/insights/latest')
  if (!data) return null
  return (
    <section className="mt-16">
      <h2 className="kicker mb-4 text-muted">What you will get</h2>
      <Insight
        item={data}
        showSlot={false}
        contextLabel={data.event_name}
        kicker={<span className="block pr-10">{data.event_name}</span>}
        href={`/weekends/${data.year}/${data.round}`}
      />
    </section>
  )
}

export function SubscribePage() {
  useTitle('Subscribe')
  const [email, setEmail] = useState('')
  const [status, setStatus] = useState<Status>('idle')
  // Honeypot, kept out of the tab order and the accessibility tree so no real user meets it. Its name
  // must mean nothing to autofill: a field called "company" gets filled for real people.
  const [trap, setTrap] = useState('')
  const doneRef = useRef<HTMLParagraphElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    loadRecaptcha()
  }, [])

  // Focus moves to the confirmation when the form is replaced, or a screen reader user is left
  // on a control that no longer exists with no idea anything happened.
  useEffect(() => {
    if (status === 'done') doneRef.current?.focus()
    // A rejected address sends focus back to the field, whose error now sits right under it.
    if (status === 'invalid') inputRef.current?.focus()
  }, [status])

  async function onSubmit(event: FormEvent) {
    event.preventDefault()
    if (status === 'submitting') return
    if (trap) {
      // Silently accept: telling a bot it was caught just teaches it what to avoid.
      setStatus('done')
      return
    }
    // The browser's own email check (empty, or not an address) before a round trip to the server.
    if (inputRef.current && !inputRef.current.validity.valid) {
      setStatus('invalid')
      inputRef.current.focus()
      return
    }
    setStatus('submitting')
    try {
      await apiPost<{ status: string }>('/subscribe', {
        email,
        recaptcha_token: await recaptchaToken(),
      })
      setStatus('done')
    } catch (err) {
      const code = err instanceof Error ? err.message : ''
      setStatus(code === '422' ? 'invalid' : code === '429' ? 'throttled' : code === '400' ? 'captcha' : 'error')
    }
  }

  const nextYear = useNextSeasonYear()
  const errorMessage = ERROR_COPY[status]

  return (
    // Outer container matches every other page so the heading's left edge lines up
    // sitewide; the lg cap keeps the content itself at a comfortable reading width.
    <main className="mx-auto max-w-[1312px] px-6 py-12 sm:py-24">
      {/* The heading sits outside the reading-width cap below. At 86.4px the wordmark line
          measures 854px, so the 672px cap was breaking it across two lines with most of the
          page still empty beside it. A max-width exists to hold body copy to a comfortable
          measure, which a one-line display heading does not need. */}
      <BlurFade>
        <div className="mb-6">
          <BackHomeButton />
        </div>
        {/* 0.9x text-7xl/text-8xl -- the same scale factor applied to the Weekends/Season
            headings, so this stays one ramp step above them exactly as it did before. */}
        <h1 className="select-none font-display text-[4.05rem] leading-[1.05] tracking-tight sm:text-[5.4rem]">
          F1 insights, in your <span className="text-accent-text">inbox</span>
        </h1>
      </BlurFade>

      <div className="max-w-2xl">
        <BlurFade>
          <p className="mt-4 text-lg text-muted">
            Three race insights built from session telemetry, plus one on qualifying, after every race weekend.
          </p>
          {nextYear && <p className="mt-2 text-lg text-ink">Get the first {nextYear} race in your inbox.</p>}
        </BlurFade>

        {/* Deliberately not wrapped in a .glass card. The form is the page's one action, and a
            panel around it would read as a widget dropped onto the page rather than the page
            itself asking. Matches the form this replaced. */}
        <BlurFade delay={0.06}>
          <div className="mt-12">
            {status === 'done' ? (
              <div className="glass rounded-panel p-7 sm:p-8">
                <p className="kicker text-accent-text">Check your inbox</p>
                <p
                  ref={doneRef}
                  tabIndex={-1}
                  className="mt-3 font-display text-3xl leading-tight tracking-tight text-ink outline-hidden"
                >
                  Confirm from your inbox.
                </p>
                <p className="mt-3 text-muted">
                  If {email || 'that address'} isn&apos;t already subscribed, we&apos;ve sent it a link with the subject
                  &ldquo;Confirm your seat on the grid&rdquo;. It works for 24 hours. Check spam or promotions if you
                  don&apos;t see it.
                </p>
                <Tooltip label="Go back to the form and enter another email" align="start">
                  <button type="button" onClick={() => setStatus('idle')} className={`${BUTTON_BOX} mt-5 min-h-11 cursor-pointer bg-surface px-4 text-lg`}>
                    Use a different address
                  </button>
                </Tooltip>
              </div>
            ) : (
              <form onSubmit={onSubmit} noValidate>
                <label htmlFor="email" className="kicker block text-muted">
                  Email
                </label>
                <input
                  ref={inputRef}
                  id="email"
                  type="email"
                  name="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  aria-describedby={errorMessage ? 'subscribe-error' : undefined}
                  aria-invalid={status === 'invalid' || undefined}
                  placeholder="you@example.com"
                  className="mt-2 w-full rounded-panel border-[1.5px] border-ink bg-surface px-4 py-3 text-ink outline-hidden transition-shadow placeholder:text-muted focus-visible:shadow-[3px_3px_0_var(--color-accent)]"
                />
                {errorMessage && (
                  <p id="subscribe-error" role="alert" className="mt-2 text-sm text-accent-text">
                    {errorMessage}
                  </p>
                )}

                {/* Off-screen rather than display:none so a naive bot still fills it. */}
                <div aria-hidden="true" className="absolute left-[-9999px] h-px w-px overflow-hidden">
                  <label htmlFor="hp_field">Leave this empty</label>
                  <input
                    id="hp_field"
                    name="hp_field"
                    type="text"
                    tabIndex={-1}
                    autoComplete="off"
                    value={trap}
                    onChange={(e) => setTrap(e.target.value)}
                  />
                </div>

                <Tooltip label="Send my confirmation email" align="start" className="relative flex">
                <button
                  type="submit"
                  disabled={status === 'submitting'}
                  className="lift mt-5 w-full rounded-panel border-[1.5px] border-ink bg-accent px-6 py-3 font-display text-2xl text-accent-ink shadow-[4px_4px_0_var(--color-shadow)] outline-hidden focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-4 focus-visible:ring-offset-bg disabled:opacity-60 sm:w-auto"
                >
                  {status === 'submitting' ? 'Sending...' : 'Email me the insights'}
                </button>
                </Tooltip>


                <p className="mt-6 text-xs leading-relaxed text-muted">
                  No spam, one email per race weekend, unsubscribe in one click. Your address is used only to send these
                  emails; signup attempts are logged to block abuse.
                  {recaptchaEnabled && (
                    <>
                      {' '}
                      Protected by reCAPTCHA, so Google&apos;s{' '}
                      <a
                        href="https://policies.google.com/privacy"
                        className="underline"
                        target="_blank"
                        rel="noreferrer"
                      >
                        Privacy Policy
                      </a>{' '}
                      and{' '}
                      <a
                        href="https://policies.google.com/terms"
                        className="underline"
                        target="_blank"
                        rel="noreferrer"
                      >
                        Terms of Service
                      </a>{' '}
                      apply.
                    </>
                  )}
                </p>
              </form>
            )}
          </div>
        </BlurFade>
        <Example />
      </div>
    </main>
  )
}

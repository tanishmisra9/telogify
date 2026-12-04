import { BackHomeButton } from '@/components/BackHomeButton'
import { useTitle } from '@/lib/useTitle'
import { BlurFade } from '@/components/BlurFade'
import { ScrollReveal } from '@/components/ScrollReveal'
import { CHANGELOG } from '@/lib/changelog'

const formatDate = (date: string) =>
  new Date(`${date}T00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })

// Same heading row and list rhythm as the Weekends page: version in the accent mono where a round number sits.
export function ChangelogPage() {
  useTitle('Changelog')
  return (
    <main className="mx-auto max-w-[1312px] px-6 py-16 sm:py-24">
      <BlurFade>
        <div className="mb-6">
          <BackHomeButton />
        </div>
        <div className="flex flex-col gap-3 border-b-2 border-ink pb-3 sm:flex-row sm:items-end sm:justify-between sm:gap-4">
          <h1 className="font-display text-[3.375rem] leading-[0.95] tracking-tight sm:text-7xl">Changelog</h1>
          <span className="kicker whitespace-nowrap text-muted">Version {__APP_VERSION__}</span>
        </div>
        <p className="mt-4 max-w-4xl text-lg leading-relaxed text-muted">What changed in each version of Telogify.</p>
      </BlurFade>
      <ol className="mt-8">
        {CHANGELOG.map(({ version, date, changes }, i) => (
          <li key={version} id={`v${version}`} className="scroll-mt-24 border-b border-border">
            <ScrollReveal delay={i < 6 ? 0.04 * i : 0} className="grid gap-2 py-6 md:grid-cols-[12rem_1fr] md:gap-8">
              <div>
                <h2 className="num text-2xl font-bold text-accent-text">{version}</h2>
                <time dateTime={date} className="mt-1 block text-sm text-muted">
                  {formatDate(date)}
                </time>
              </div>
              <ul className="space-y-1.5 text-lg leading-relaxed">
                {changes.map((change) => (
                  <li key={change}>{change}</li>
                ))}
              </ul>
            </ScrollReveal>
          </li>
        ))}
      </ol>
    </main>
  )
}

// The history shown at /changelog, newest first. The top version must equal frontend/package.json's
// (`node scripts/check-version.mjs`, run in CI). Plain module, no `@/` imports: the check runs it with Node.

export type Release = { version: string; date: string; changes: string[] }

export const CHANGELOG: Release[] = [
  {
    version: '1.10.0',
    date: '2026-12-02',
    changes: [
      "The last race's email ends the season with how much data we looked at that year.",
      'Trends: switch between seasons, see how far a season has got, and download its data as a CSV.',
      'A printable season report: the season\'s figures, the final rankings with their round-by-round charts, and every race\'s podium.',
      'When a season ends, the home page shows its figures and shuffles through insights from every weekend of it.',
      'The Weekends list marks rounds that have not run yet, or are still waiting for data, with their date.',
      'The site now has a version number, in the footer, and this changelog.',
    ],
  },
  {
    version: '1.9.1',
    date: '2026-11-30',
    changes: ['Fixed unsubscribe links in automatically sent emails.'],
  },
  {
    version: '1.9.0',
    date: '2026-11-29',
    changes: ['Export any chart as a PNG or JPEG, with an optional 16:9 frame.'],
  },
  {
    version: '1.8.0',
    date: '2026-11-28',
    changes: [
      'Practice: switch between sessions, and a team ranking.',
      'Race weekends: a Top speeds card with every driver\'s top speed on each lap.',
    ],
  },
  {
    version: '1.7.0',
    date: '2026-11-19',
    changes: ['Race weekends: a qualifying segment ladder and a race results graphic.'],
  },
  {
    version: '1.6.0',
    date: '2026-11-16',
    changes: ['The Season page became Trends, with ranking tables and form arrows.'],
  },
  {
    version: '1.5.0',
    date: '2026-11-11',
    changes: [
      'Race start analysis: a card on each race weekend and a season ranking.',
      'The Weekends list is grouped by year.',
    ],
  },
  {
    version: '1.4.1',
    date: '2026-11-06',
    changes: ['Races are still analysed when the main timing feed is incomplete.'],
  },
  {
    version: '1.4.0',
    date: '2026-10-31',
    changes: ['A How it works page, traced through a real insight.'],
  },
  {
    version: '1.3.1',
    date: '2026-10-13',
    changes: ['Finishing orders wait for complete official results.'],
  },
  {
    version: '1.3.0',
    date: '2026-09-11',
    changes: ['A Sprint Qualifying section on sprint weekends.'],
  },
  {
    version: '1.2.0',
    date: '2026-08-21',
    changes: ['The email digest is sent automatically after each race.'],
  },
  {
    version: '1.1.0',
    date: '2026-08-04',
    changes: ['Sign up for the email digest, with a confirmation email and one-click unsubscribe.'],
  },
  {
    version: '1.0.0',
    date: '2026-07-26',
    changes: [
      'First public release: weekend insights and charts, the Season page, a race countdown, the email digest and automatic weekend updates.',
    ],
  },
]

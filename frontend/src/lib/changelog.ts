// The history shown at /changelog, newest first. The top version must equal frontend/package.json's
// (`node scripts/check-version.mjs`, run in CI). Plain module, no `@/` imports: the check runs it with Node.

export type Release = { version: string; date: string; changes: string[] }

export const CHANGELOG: Release[] = [
  {
    version: '1.12.1',
    date: '2026-12-03',
    changes: [
      "Better keyboard and screen reader support: chart bars and scrolling areas can be reached, Fight to pole can be read with the arrow keys, and tables and buttons are named correctly.",
      "Higher contrast in night mode, outlines on pale team lines in day mode, tooltips that close with Escape, and a mobile menu that behaves when the screen widens.",
    ],
  },
  {
    version: '1.12.0',
    date: '2026-12-03',
    changes: [
      "Gap by round now reads in real units (seconds a lap, percent, overall score), opens on Race pace, and Cumulative is now called Overall.",
      "The by-round charts open on the latest rounds on narrow screens.",
      "Plainer explanations on Trends, including what the arrows mean, and Download data is now Download CSV.",
      "Chart lists say what selecting a team does and have a Show all teams button.",
    ],
  },
  {
    version: '1.11.0',
    date: '2026-12-03',
    changes: [
      "The home page leads with the latest race: its button, then its top insight above the next-race countdown.",
      "Weekend pages have jump links on phones and smaller screens, links to the previous and next round, Practice folded once the race is in, and the finishing order first under Race.",
      "The Weekends list starts with the latest insights and shows each round's date.",
      "Before a race weekend, one countdown for the next session instead of one per section.",
      "A short signup prompt after the insights, on Trends and on How it works, and a clearer signup page with an example.",
      "Each page has its own title, and shared links show a description and preview image.",
    ],
  },
  {
    version: '1.10.2',
    date: '2026-12-03',
    changes: [
      "A round that has not run no longer shows as analysed, and the latest weekend link opens the newest one with insights.",
      "Signup says what went wrong when the spam check cannot run, and its hourly limit now counts each visitor separately.",
      "A used confirmation link no longer tells subscribers it failed, and a delayed welcome email no longer breaks confirmation.",
      "A card that fails to load says so and offers a retry.",
      "Corrected wording in the emails and on the site about what the figures and the digest contain.",
    ],
  },
  {
    version: '1.10.1',
    date: '2026-12-03',
    changes: ['The home and Trends buttons now share one shape, two to a row on phones.'],
  },
  {
    version: '1.10.0',
    date: '2026-12-03',
    changes: [
      "The last race's email ends the season with how much data we looked at that year.",
      'Trends: switch between seasons, see how far a season has got, and download its data as a CSV.',
      'A printable season report: the season\'s figures, the final rankings with their round-by-round charts, race wins and podiums per driver, and every race\'s podium, in white or dark to match your theme.',
      'Moving from one button to the next shows its tooltip straight away.',
      'When a season ends, the home page shows its figures and shuffles through insights from every weekend of it.',
      'The Weekends list marks rounds that have not run yet, or are still waiting for data, with their date.',
      'The final pace ranking on the home page says what it measures and how far behind the leader each team is.',
      'The site now has a version number, in the footer, and this changelog.',
      "The fight to pole now compares each driver's lap from the last qualifying segment they set a valid lap in, so a wet final shootout shows the real pole lap.",
      'Red now marks only the figures an insight cites; ranking shades and knocked-out cars are in ink.',
      'Better contrast for red text and greyed rows in both themes, larger tap targets, and a skip-to-content link.',
      'Chart readouts open from the keyboard and are read out by screen readers; reduced-motion settings are respected everywhere.',
      'The subscribe form checks the address before sending it and shows any problem right under the field.',
      'Insight cards on phones put the number above the heading, so the text uses the full width.',
      'The Trends charts can be read from the keyboard: tab to a chart, press Enter, then use the arrow keys to step through its points.',
      'Every chart now carries its figures as a table for screen readers, and keyboard focus is clearly outlined.',
      'The home page leads with two buttons, Browse and Subscribe; Finishing order now spans the full width like the other charts.',
      'Trends links the season report and the CSV download as two separate, labelled options.',
      'Chart legends drop their team-colour fills; the colour stays on the mark beside each name.',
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

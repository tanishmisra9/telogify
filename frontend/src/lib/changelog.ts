// The history shown at /changelog, newest first. The top version must equal frontend/package.json's
// (`node scripts/check-version.mjs`, run in CI). Plain module, no `@/` imports: the check runs it with Node.

export type Release = { version: string; date: string; changes: string[] }

export const CHANGELOG: Release[] = [
  {
    version: '1.13.4.1',
    date: '2026-12-04',
    changes: [
      "Hovering the footer credit underlines only the Instagram handle.",
    ],
  },
  {
    version: '1.13.4',
    date: '2026-12-04',
    changes: [
      "Hovering the latest insight on the home page only lifts the card; the headline no longer turns red in a tinted box.",
      "The Mirco Bartolozzi credit in the footer underlines on hover, like the version number.",
      "Reworded that credit as a sentence, without the colon.",
    ],
  },
  {
    version: '1.13.3',
    date: '2026-12-04',
    changes: [
      "The home page buttons are raised boxes again.",
    ],
  },
  {
    version: '1.13.2',
    date: '2026-12-04',
    changes: [
      "Buttons are now flat, square-cornered outlines that rise slightly on hover, in place of raised boxes, including the image download button.",
      "Race weekend insights are back to the headline above the text.",
      "The home page no longer asks you to subscribe a second time at the bottom.",
    ],
  },
  {
    version: '1.13.1',
    date: '2026-12-03',
    changes: [
      "A race weekend keeps its countdown to the next session after first practice.",
      "Section jumps land just under the header, and the side rail's arrows keep stepping.",
      "Tooltips no longer block the control under them, and each qualifying segment toggle is named.",
      "Power unit charts say power unit, a season with only practice says it has nothing to rank, and the page no longer shifts when the jump links load.",
    ],
  },
  {
    version: '1.13.0',
    date: '2026-12-03',
    changes: [
      "On phones, bar charts, car character and the finishing order are lists that no longer scroll sideways.",
      "Long chart explanations are folded behind How to read this chart, above the chart, and desktop-only charts offer Copy link.",
      "Tidier cards: a Read why cue on closed insights, a side-by-side layout on wide screens, rounder axis steps and values on Fight to pole.",
      "Moving between rounds no longer shows the previous round's figures, and a year or round with nothing yet says so instead of failing to load.",
      "Signup says when the season is over and offers the first race of the next one.",
    ],
  },
  {
    version: '1.12.2',
    date: '2026-12-03',
    changes: [
      "Plainer wording across the site and emails: how the insights are made, unsubscribing, chart captions and card names such as How the race unfolded.",
      "Every button now has a tooltip saying what it does.",
    ],
  },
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
      'When a season ends, the home page shows its figures and shuffles through insights from every weekend of it.',
      'The Weekends list marks rounds that have not run yet, or are still waiting for data, with their date.',
      'The final pace ranking on the home page says what it measures and how far behind the leader each team is.',
      'The site now has a version number, in the footer, and this changelog.',
      "The fight to pole now compares each driver's lap from the last qualifying segment they set a valid lap in, so a wet final shootout shows the real pole lap.",
      "Easier to use without a mouse or with a screen reader: charts can be read from the keyboard and carry their figures as tables, with better contrast, larger tap targets and reduced-motion support.",
      'The subscribe form checks the address before sending it and shows any problem right under the field.',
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

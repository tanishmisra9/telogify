import type { ReactNode } from 'react'

// Wrap measurement-like tokens so the number AND its metric read as one red unit:
// ordinals stay whole ("11th", "22nd"), and spelled-out or symbol units are kept intact
// ("3.994 seconds", "329 km/h", "95%"), never split into "3.994 s" + "econds".
// Longer units precede shorter ones so "seconds" wins over "s", "metres" over "m".
const METRIC_UNIT = /seconds?|sec|metres?|meters?|km\/h|kph|mph|m\/s²|m|s|%/i

/** Non-breaking space between a number and its unit so headings do not break "0.058" / "s". */
export function bindMetricSpaces(text: string): string {
  const re = new RegExp(`(~?\\d[\\d.,]*)\\s+(${METRIC_UNIT.source})(?=\\b)`, 'gi')
  return text.replace(re, '$1\u00a0$2')
}

// The leading (?<![A-Za-z\d]) stops digits embedded in name tokens from reading as data ("Haas
// F1 Team" must not highlight the "1"); \d is in the lookbehind too so a blocked run stays
// blocked ("W17" must not fall through to match the "7"). A real number is never preceded by a
// bare digit: the earlier digit would have started the match itself. The trailing (?![a-zA-Z])
// stops the bare "s"/"m" unit alternatives from swallowing the first letter of the next word
// ("lap 7, served" must not match "7, s" out of "served"). Red means a cited figure, so a label's number
// stays ink ("Sector 2", "Turn 8", "Round 3"), and so does every number in a run of them ("Turns 8 and 9",
// "Sectors 1, 2 and 3", "Turns 4-6"), and the number stops at its last digit: a sentence's
// trailing comma or full stop is not part of the figure ("3," and "1." used to turn red).
const UNITS = 'seconds?|metres?|meters?|km\\/h|mph|m\\/s²|°C|%|km|m|s'
// \b: "around" and "return" end in a label word and are not labels.
const LABEL = '\\b(?:[Ss]ectors?|[Tt]urns?|[Cc]orners?|[Rr]ounds?)'
// A later number in a label run ("Turns 8 and 9"): only a bare integer, so "Sector 2 and 0.3 seconds" still accents the figure.
const LABEL_RUN = `${LABEL}\\s\\d+(?:(?:,\\s*|\\s(?:and|or|to)\\s|-)\\d+)*(?:,\\s*|\\s(?:and|or|to)\\s|-)`
const NUM_RE = new RegExp(
  `(?<![A-Za-z\\d])(?<!${LABEL}\\s)(?!(?<=${LABEL_RUN})\\d+(?!\\d|\\.\\d|,\\d|st|nd|rd|th|\\s(?:laps?|cars?|places?|points?)\\b|\\s?(?:${UNITS})(?![a-zA-Z])))` +
    `(\\d+(?:[.,]\\d+)*(?:st|nd|rd|th|\\s?(?:${UNITS})(?![a-zA-Z]))?)`,
  'g',
)

export function emphasize(text: string): ReactNode[] {
  return text.split(NUM_RE).map((part, i) =>
    i % 2 === 1 ? (
      <span key={i} className="num text-accent-text">
        {part}
      </span>
    ) : (
      <span key={i}>{part}</span>
    ),
  )
}

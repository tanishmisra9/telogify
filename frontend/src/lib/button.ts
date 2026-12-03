// The one boxed-button look (ink border, hard offset shadow, display face). Callers add size and fill.
export const BUTTON_BOX =
  'lift inline-flex items-center justify-center rounded-panel border-[1.5px] border-ink font-display shadow-[4px_4px_0_var(--color-shadow)]'

// The page-level pair or set of choices (home, Trends): two to a row on a phone.
export const BUTTON_CHOICE = `${BUTTON_BOX} min-h-14 w-full whitespace-nowrap px-2 text-base min-[360px]:text-xl sm:px-6 sm:text-2xl`

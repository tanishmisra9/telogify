// The one button look: square-cornered, flat, 2px outline. Hover is a small rise and nothing else (the offset shadow
// belongs to cards). Callers add size.
const BOX =
  'inline-flex cursor-pointer items-center justify-center rounded-panel border-2 text-center font-display font-medium tracking-tight transition-transform duration-200 ease-out hover:-translate-y-0.5 active:translate-y-0 motion-reduce:hover:translate-y-0 disabled:cursor-default disabled:opacity-60 disabled:hover:translate-y-0'

export const BUTTON_OUTLINE = `${BOX} border-ink text-ink active:bg-accent/10`

// The primary action.
export const BUTTON_FILLED = `${BOX} border-accent bg-accent text-accent-ink`

// The size of the Trends pair of choices: two to a row on a phone.
export const CHOICE_SIZE = 'min-h-12 w-full whitespace-nowrap px-2 text-base min-[360px]:text-lg sm:px-6 sm:text-xl'

// Offered inside a StatusPage and the signup form: the page's main action, full width on a phone.
export const ACTION_SIZE = 'min-h-12 px-6 text-xl max-sm:w-full'

// The home page's four choices are the exception: the raised box with the offset shadow (owner, 2026-12-04).
export const BUTTON_HOME =
  'lift inline-flex min-h-14 w-full items-center justify-center whitespace-nowrap rounded-panel border-[1.5px] border-ink px-2 font-display text-base shadow-[4px_4px_0_var(--color-shadow)] min-[360px]:text-xl sm:px-6 sm:text-2xl'

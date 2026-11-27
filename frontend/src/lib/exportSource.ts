import { createContext } from 'react'

// Where exported chart images come from ("2026 British Grand Prix", "2026 season"): set once per page, read by every
// ExportButton, so no chart has to thread it through its props.
export const ExportSource = createContext('')

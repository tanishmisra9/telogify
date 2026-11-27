// Lap-time text for the qualifying segment ladder. Every figure arrives computed from the API (cut time, gaps).

/** 87.452 -> "1:27.452". Rounds to the millisecond first so 59.9996 reads "1:00.000", never "0:60.000". */
export function formatLap(seconds: number): string {
  const ms = Math.round(seconds * 1000)
  const m = Math.floor(ms / 60000)
  return `${m}:${((ms - m * 60000) / 1000).toFixed(3).padStart(6, '0')}`
}

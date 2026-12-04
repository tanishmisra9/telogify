import { m, type SVGMotionProps } from 'framer-motion'
import { isPaleTeamColor } from '@/lib/teamColors'

type Shared = { color: string; width: number }

// One team's chart line. A pale team colour (Mercedes cyan, Haas grey...) disappears into cream paper, so it is drawn
// over a slightly wider ink casing; `--color-casing` is transparent in night mode, where those colours already read.
// The casing takes the same motion props, so the two draw in and morph together.
function layers<P extends object>(El: React.ComponentType<P>, { color, width, ...props }: Shared & P) {
  const common = { fill: 'none', strokeLinecap: 'round', strokeLinejoin: 'round', ...props }
  return (
    <m.g exit={{ opacity: 0 }}>
      {isPaleTeamColor(color) && <El {...(common as unknown as P)} stroke="var(--color-casing)" strokeWidth={width + 1.5} aria-hidden />}
      <El {...(common as unknown as P)} stroke={color} strokeWidth={width} />
    </m.g>
  )
}

export function TeamPath(props: Shared & SVGMotionProps<SVGPathElement>) {
  return layers<SVGMotionProps<SVGPathElement>>(m.path, props)
}

export function TeamSegment(props: Shared & SVGMotionProps<SVGLineElement>) {
  return layers<SVGMotionProps<SVGLineElement>>(m.line, props)
}

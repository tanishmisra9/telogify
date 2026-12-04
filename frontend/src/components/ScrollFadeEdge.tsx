// Right-edge hint that a horizontally-scrolling chart has more content off-screen: a soft fade
// to the card's own paper color (not a blur -- this site's editorial-brutalist cards don't do
// decorative blur) that disappears once there's nothing left to scroll to.
export function ScrollFadeEdge({ visible, side = 'right' }: { visible: boolean; side?: 'left' | 'right' }) {
  return (
    <div
      aria-hidden
      data-export="omit"
      className={`pointer-events-none absolute inset-y-0 w-8 from-surface/60 to-transparent transition-opacity duration-200 ${
        side === 'left' ? 'left-0 bg-gradient-to-r' : 'right-0 bg-gradient-to-l'
      } ${
        visible ? 'opacity-100' : 'opacity-0'
      }`}
    />
  )
}

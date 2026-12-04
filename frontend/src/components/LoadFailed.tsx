import { Tooltip } from '@/components/Tooltip'
import { BUTTON_BOX } from '@/lib/button'

// A failed fetch says so and offers a way out, instead of an endless skeleton or a false "no data".
export function LoadFailed({ what }: { what: string }) {
  return (
    <div className="glass flex w-full flex-col items-start gap-4 rounded-panel p-5 sm:p-6">
      <p role="alert" className="text-muted">
        Couldn&apos;t load {what}.
      </p>
      <Tooltip label="Reload the page and fetch it again">
        <button type="button" onClick={() => window.location.reload()} className={`${BUTTON_BOX} min-h-11 cursor-pointer bg-surface px-5 text-xl`}>
          Try again
        </button>
      </Tooltip>
    </div>
  )
}

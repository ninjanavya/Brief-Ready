import { useEffect, useRef } from 'react'

const DIALOG_COPY = {
  sync: {
    title: 'Discard manual brief edits?',
    description:
      'Syncing with the latest results will overwrite your manual edits in the Final Project Brief. This action cannot be undone.',
    confirmLabel: 'Discard Edits & Sync',
  },
  analyze: {
    title: 'Discard manual brief edits and generate a new brief?',
    description:
      'Generating a new brief will clear the current analysis and overwrite your manual edits in the Final Project Brief. This action cannot be undone.',
    confirmLabel: 'Discard Edits & Generate Brief',
  },
}

function ConfirmDiscardDialog({ action, onCancel, onConfirm }) {
  const cancelButtonRef = useRef(null)

  useEffect(() => {
    if (!action) {
      return undefined
    }

    cancelButtonRef.current?.focus()

    function handleKeyDown(event) {
      if (event.key === 'Escape') {
        onCancel()
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [action, onCancel])

  if (!action) {
    return null
  }

  const copy = DIALOG_COPY[action] ?? DIALOG_COPY.sync

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
      onClick={onCancel}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="confirm-discard-title"
        aria-describedby="confirm-discard-description"
        className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-lg"
        onClick={(event) => event.stopPropagation()}
      >
        <h2
          id="confirm-discard-title"
          className="text-base font-semibold text-slate-900 sm:text-lg"
        >
          {copy.title}
        </h2>
        <p
          id="confirm-discard-description"
          className="mt-2 text-sm leading-relaxed text-slate-600"
        >
          {copy.description}
        </p>

        <div className="mt-6 flex flex-wrap justify-end gap-2.5">
          <button
            ref={cancelButtonRef}
            type="button"
            onClick={onCancel}
            className="inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="inline-flex items-center justify-center rounded-lg bg-rose-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-rose-700"
          >
            {copy.confirmLabel}
          </button>
        </div>
      </div>
    </div>
  )
}

export default ConfirmDiscardDialog

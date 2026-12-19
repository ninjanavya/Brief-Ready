import {
  getPreservedResultsRetryHint,
  resolveSectionDisplayState,
} from '../utils/sectionGeneration.js'

const STATUS_STYLES = {
  Confirmed: {
    badgeClass: 'bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-600/20',
    cardClass: 'border-slate-200 border-l-4 border-l-emerald-500 bg-white',
    markerClass: 'border-emerald-500 bg-emerald-50 text-emerald-700',
    markerSymbol: '✓',
  },
  'Requires Confirmation': {
    badgeClass: 'bg-amber-50 text-amber-800 ring-1 ring-inset ring-amber-600/20',
    cardClass: 'border-amber-200/90 border-l-4 border-l-amber-500 bg-amber-50/20',
    markerClass: 'border-amber-400 border-dashed bg-white text-amber-700',
    markerSymbol: '?',
  },
}

function DeliverablesSection({
  isLoading,
  error,
  deliverables,
  onGenerate,
}) {
  const items = deliverables?.deliverables ?? null
  const display = resolveSectionDisplayState({
    items,
    isLoading,
    error,
  })
  const confirmedCount = items
    ? items.filter((item) => !item.requires_confirmation && item.status === 'Confirmed').length
    : 0
  const confirmationCount = items ? items.length - confirmedCount : 0

  return (
    <section
      aria-labelledby="deliverables-heading"
      className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4">
        <div>
          <h2
            id="deliverables-heading"
            className="text-lg font-semibold text-slate-900"
          >
            Deliverables Checklist
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Practical project deliverables grounded in confirmed requirements without assumed features or tech.
          </p>
        </div>

        <button
          type="button"
          onClick={onGenerate}
          disabled={display.buttonDisabled}
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isLoading ? (
            <>
              <span
                aria-hidden="true"
                className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white"
              />
              Generating Checklist...
            </>
          ) : (
            'Generate Deliverables Checklist'
          )}
        </button>
      </div>

      {isLoading && (
        <div
          role="status"
          aria-live="polite"
          className="mt-4 flex items-center gap-3 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700"
        >
          <span
            aria-hidden="true"
            className="h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-slate-300 border-t-slate-900"
          />
          Generating deliverables checklist from confirmed requirements...
        </div>
      )}

      {display.showError && (
        <div
          role="alert"
          className="mt-4 flex flex-wrap items-start justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
        >
          <div className="min-w-0 flex-1">
            <p className="font-semibold">Unable to generate deliverables checklist</p>
            <p className="mt-1">{error}</p>
            <p className="mt-1 text-xs text-rose-700">
              {getPreservedResultsRetryHint({
                sectionName: 'deliverables checklist',
                hasExistingItems: display.hasExistingItems,
              })}
            </p>
          </div>
          <button
            type="button"
            onClick={onGenerate}
            disabled={display.buttonDisabled}
            className="shrink-0 rounded-md border border-rose-300 bg-white px-3 py-1.5 text-xs font-semibold text-rose-800 transition hover:bg-rose-100 disabled:cursor-not-allowed disabled:opacity-60"
          >
            Retry
          </button>
        </div>
      )}

      {display.showEmpty && (
        <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-700">
          No deliverables were generated for these findings.
        </div>
      )}

      {display.showItems && (
        <div className="mt-5 space-y-4">
          <div className="flex flex-wrap items-center gap-2 text-xs font-medium">
            <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-emerald-700 ring-1 ring-inset ring-emerald-600/20">
              Confirmed: {confirmedCount}
            </span>
            <span className="rounded-full bg-amber-50 px-2.5 py-1 text-amber-800 ring-1 ring-inset ring-amber-600/20">
              Requires Confirmation: {confirmationCount}
            </span>
          </div>

          <ul className="space-y-3">
            {items.map((item, index) => {
              const resolvedStatus = item.requires_confirmation
                ? 'Requires Confirmation'
                : item.status
              const style =
                STATUS_STYLES[resolvedStatus] ?? STATUS_STYLES['Requires Confirmation']

              return (
                <li
                  key={`${item.title}-${index}`}
                  className={`rounded-lg border p-4 ${style.cardClass}`}
                >
                  <div className="flex items-start gap-3">
                    <span
                      aria-hidden="true"
                      className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded border text-xs font-bold ${style.markerClass}`}
                    >
                      {style.markerSymbol}
                    </span>

                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <h3 className="text-sm font-semibold text-slate-900 sm:text-base">
                          {item.title}
                        </h3>
                        <span
                          className={`shrink-0 rounded-md px-2 py-0.5 text-xs font-medium ${style.badgeClass}`}
                        >
                          {resolvedStatus}
                        </span>
                      </div>

                      <p className="mt-1.5 text-sm leading-relaxed text-slate-700">
                        {item.description}
                      </p>

                      {item.based_on && (
                        <p className="mt-2 text-xs text-slate-500">
                          <span className="font-semibold uppercase tracking-wide">
                            Based on:
                          </span>{' '}
                          <span className="text-slate-700">{item.based_on}</span>
                        </p>
                      )}
                    </div>
                  </div>
                </li>
              )
            })}
          </ul>
        </div>
      )}
    </section>
  )
}

export default DeliverablesSection

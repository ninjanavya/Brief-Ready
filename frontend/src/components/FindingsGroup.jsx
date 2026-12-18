import { isExplicitExclusionFinding } from '../utils/buildFinalBrief.js'
import { isFindingQuoteClickable } from '../utils/highlightQuote.js'

const GROUP_CONFIG = {
  Confirmed: {
    title: 'Confirmed',
    subtitle: 'Explicitly stated requirements backed by an exact quote from the request.',
    badgeClass: 'bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-600/20',
    countClass: 'bg-emerald-100 text-emerald-800',
    cardClass: 'border-slate-200 border-l-4 border-l-emerald-500 bg-white',
    quoteBoxClass:
      'border-emerald-200 bg-emerald-50/50 text-slate-800 hover:border-emerald-300 hover:bg-emerald-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-1',
    selectedQuoteBoxClass:
      'border-emerald-500 bg-emerald-100/70 text-slate-900 ring-2 ring-emerald-500/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:ring-offset-1',
    selectedPillClass: 'bg-emerald-600 text-white',
  },
  Unclear: {
    title: 'Unclear',
    subtitle: 'Mentioned in the request using vague or subjective terms that need clarification.',
    badgeClass: 'bg-amber-50 text-amber-800 ring-1 ring-inset ring-amber-600/20',
    countClass: 'bg-amber-100 text-amber-900',
    cardClass: 'border-slate-200 border-l-4 border-l-amber-500 bg-white',
    quoteBoxClass:
      'border-amber-200 bg-amber-50/50 text-slate-800 hover:border-amber-300 hover:bg-amber-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600 focus-visible:ring-offset-1',
    selectedQuoteBoxClass:
      'border-amber-500 bg-amber-100/70 text-slate-900 ring-2 ring-amber-500/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-700 focus-visible:ring-offset-1',
    selectedPillClass: 'bg-amber-600 text-white',
  },
  Missing: {
    title: 'Missing',
    subtitle: 'Essential project details not provided anywhere in the original request.',
    badgeClass: 'bg-rose-50 text-rose-700 ring-1 ring-inset ring-rose-600/20',
    countClass: 'bg-rose-100 text-rose-800',
    cardClass: 'border-rose-200/80 border-l-4 border-l-rose-400 bg-rose-50/20',
    quoteBoxClass: '',
    selectedQuoteBoxClass: '',
    selectedPillClass: '',
  },
}

function FindingsGroup({
  classification,
  findings,
  selectedFindingKey = null,
  onSelectQuote,
}) {
  const config = GROUP_CONFIG[classification]

  return (
    <section
      aria-labelledby={`group-${classification.toLowerCase()}`}
      className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6"
    >
      <div className="mb-4 flex flex-wrap items-start justify-between gap-2 border-b border-slate-100 pb-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h3
              id={`group-${classification.toLowerCase()}`}
              className="text-lg font-semibold text-slate-900"
            >
              {config.title}
            </h3>
            <span
              className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${config.countClass}`}
            >
              {findings.length}
            </span>
          </div>
          <p className="mt-1 text-sm text-slate-600">{config.subtitle}</p>
        </div>
      </div>

      {findings.length === 0 ? (
        <p className="rounded-lg border border-dashed border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-500">
          No {classification.toLowerCase()} findings identified.
        </p>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {findings.map((finding, index) => {
            const findingKey = `${classification}-${index}`
            const isClickable = isFindingQuoteClickable(finding, classification)
            const isSelected = isClickable && selectedFindingKey === findingKey
            const isUnverified = finding.evidence_status === 'unverified'
            const isExplicitExclusion =
              finding.classification === 'Unclear' && isExplicitExclusionFinding(finding)

            return (
              <article
                key={`${classification}-${finding.requirement}-${index}`}
                className={`flex flex-col justify-between rounded-lg border p-4 ${config.cardClass}`}
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <h4 className="text-base font-semibold text-slate-900">
                      {finding.requirement}
                    </h4>
                    <div className="flex shrink-0 flex-wrap items-center justify-end gap-1.5">
                      {isUnverified && (
                        <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700 ring-1 ring-inset ring-slate-300">
                          Unverified · Manual Review
                        </span>
                      )}
                      {isExplicitExclusion && (
                        <span className="rounded-md bg-rose-50 px-2 py-0.5 text-xs font-medium text-rose-800 ring-1 ring-inset ring-rose-600/20">
                          Explicit Exclusion · Out of Scope
                        </span>
                      )}
                      <span
                        className={`rounded-md px-2 py-0.5 text-xs font-medium ${config.badgeClass}`}
                      >
                        {finding.classification}
                      </span>
                    </div>
                  </div>

                  <p className="mt-2.5 text-sm leading-relaxed text-slate-700">
                    {finding.explanation}
                  </p>
                </div>

                <div className="mt-4">
                  {!isClickable ? (
                    <div
                      className={`rounded-md border border-dashed px-3 py-2 text-xs ${
                        isUnverified
                          ? 'border-amber-300 bg-amber-50/60 text-amber-900'
                          : 'border-rose-200 bg-white/80 text-rose-700'
                      }`}
                    >
                      {isUnverified ? (
                        <>
                          <span className="font-semibold">
                            Unverified evidence (manual review required):
                          </span>{' '}
                          Exact supporting quote could not be verified.
                        </>
                      ) : (
                        <>
                          <span className="font-semibold">No supporting quote:</span>{' '}
                          Not provided in the original request.
                        </>
                      )}
                    </div>
                  ) : (
                    <button
                      type="button"
                      aria-pressed={isSelected}
                      onClick={() =>
                        onSelectQuote?.({
                          key: findingKey,
                          groupClassification: classification,
                          classification: finding.classification,
                          requirement: finding.requirement,
                          quote: finding.supporting_quote,
                        })
                      }
                      className={`block w-full cursor-pointer rounded-md border px-3 py-2 text-left text-xs transition ${
                        isSelected
                          ? config.selectedQuoteBoxClass
                          : config.quoteBoxClass
                      }`}
                    >
                      <span className="flex items-center justify-between gap-2">
                        <span className="font-semibold uppercase tracking-wide text-slate-500">
                          Supporting quote
                        </span>
                        <span
                          className={`rounded px-1.5 py-0.5 text-[11px] font-medium ${
                            isSelected
                              ? config.selectedPillClass
                              : 'bg-white/80 text-slate-600 ring-1 ring-inset ring-slate-300/70'
                          }`}
                        >
                          {isSelected ? 'Highlighted' : 'Highlight in request'}
                        </span>
                      </span>
                      <span className="mt-1 block font-mono text-xs leading-relaxed text-slate-900">
                        &ldquo;{finding.supporting_quote}&rdquo;
                      </span>
                    </button>
                  )}
                </div>
              </article>
            )
          })}
        </div>
      )}
    </section>
  )
}

export default FindingsGroup

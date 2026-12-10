const GROUP_CONFIG = {
  Confirmed: {
    title: 'Confirmed',
    subtitle: 'Explicitly stated requirements backed by an exact quote from the request.',
    badgeClass: 'bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-600/20',
    countClass: 'bg-emerald-100 text-emerald-800',
    cardClass: 'border-slate-200 border-l-4 border-l-emerald-500 bg-white',
    quoteBoxClass: 'border-emerald-200 bg-emerald-50/50 text-slate-800',
  },
  Unclear: {
    title: 'Unclear',
    subtitle: 'Mentioned in the request using vague or subjective terms that need clarification.',
    badgeClass: 'bg-amber-50 text-amber-800 ring-1 ring-inset ring-amber-600/20',
    countClass: 'bg-amber-100 text-amber-900',
    cardClass: 'border-slate-200 border-l-4 border-l-amber-500 bg-white',
    quoteBoxClass: 'border-amber-200 bg-amber-50/50 text-slate-800',
  },
  Missing: {
    title: 'Missing',
    subtitle: 'Essential project details not provided anywhere in the original request.',
    badgeClass: 'bg-rose-50 text-rose-700 ring-1 ring-inset ring-rose-600/20',
    countClass: 'bg-rose-100 text-rose-800',
    cardClass: 'border-rose-200/80 border-l-4 border-l-rose-400 bg-rose-50/20',
    quoteBoxClass: '',
  },
}

function FindingsGroup({ classification, findings }) {
  const config = GROUP_CONFIG[classification]
  const isMissing = classification === 'Missing'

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
          {findings.map((finding, index) => (
            <article
              key={`${classification}-${finding.requirement}-${index}`}
              className={`flex flex-col justify-between rounded-lg border p-4 ${config.cardClass}`}
            >
              <div>
                <div className="flex items-start justify-between gap-3">
                  <h4 className="text-base font-semibold text-slate-900">
                    {finding.requirement}
                  </h4>
                  <span
                    className={`shrink-0 rounded-md px-2 py-0.5 text-xs font-medium ${config.badgeClass}`}
                  >
                    {finding.classification}
                  </span>
                </div>

                <p className="mt-2.5 text-sm leading-relaxed text-slate-700">
                  {finding.explanation}
                </p>
              </div>

              <div className="mt-4">
                {isMissing || !finding.supporting_quote ? (
                  <div className="rounded-md border border-dashed border-rose-200 bg-white/80 px-3 py-2 text-xs text-rose-700">
                    <span className="font-semibold">No supporting quote:</span>{' '}
                    Not provided in the original request.
                  </div>
                ) : (
                  <div
                    className={`rounded-md border px-3 py-2 text-xs ${config.quoteBoxClass}`}
                  >
                    <span className="block font-semibold uppercase tracking-wide text-slate-500">
                      Supporting quote
                    </span>
                    <blockquote className="mt-1 font-mono text-xs leading-relaxed text-slate-900">
                      &ldquo;{finding.supporting_quote}&rdquo;
                    </blockquote>
                  </div>
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  )
}

export default FindingsGroup

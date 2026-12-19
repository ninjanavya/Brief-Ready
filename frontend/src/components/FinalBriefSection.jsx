function FinalBriefSection({
  briefText,
  hasManualEdits,
  hasUnresolvedItems,
  copyState,
  downloadState,
  onChange,
  onCopy,
  onDownloadMarkdown,
  onReset,
}) {
  return (
    <section
      aria-labelledby="final-brief-heading"
      className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-4">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h2
              id="final-brief-heading"
              className="text-lg font-semibold text-slate-900"
            >
              Final Project Brief
            </h2>
            {hasUnresolvedItems ? (
              <span className="rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-800 ring-1 ring-inset ring-amber-600/20">
                Contains Unresolved Items
              </span>
            ) : (
              <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700 ring-1 ring-inset ring-emerald-600/20">
                All Requirements Confirmed
              </span>
            )}
            {hasManualEdits && (
              <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700">
                Edited
              </span>
            )}
          </div>
          <p className="mt-1 text-sm text-slate-600">
            Review and edit the structured brief directly before copying it to share with your client or team.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {hasManualEdits && (
            <button
              type="button"
              onClick={onReset}
              className="inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50"
            >
              Sync Latest Results
            </button>
          )}
          <button
            type="button"
            onClick={onDownloadMarkdown}
            disabled={!briefText.trim()}
            className="inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
          >
            Download Markdown
          </button>
          <button
            type="button"
            onClick={onCopy}
            disabled={!briefText.trim()}
            className="inline-flex items-center justify-center rounded-lg bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
          >
            Copy Brief
          </button>
        </div>
      </div>

      {copyState?.status === 'success' && (
        <div
          role="status"
          aria-live="polite"
          className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm font-medium text-emerald-800"
        >
          {copyState.message}
        </div>
      )}

      {copyState?.status === 'error' && (
        <div
          role="alert"
          className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-800"
        >
          <span className="font-semibold">Unable to copy brief: </span>
          {copyState.message}
        </div>
      )}

      {downloadState?.status === 'success' && (
        <div
          role="status"
          aria-live="polite"
          className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm font-medium text-emerald-800"
        >
          {downloadState.message}
        </div>
      )}

      {downloadState?.status === 'error' && (
        <div
          role="alert"
          className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-800"
        >
          <span className="font-semibold">Unable to download brief: </span>
          {downloadState.message}
        </div>
      )}

      <div className="mt-4">
        <label
          htmlFor="final-brief-editor"
          className="block text-xs font-semibold uppercase tracking-wide text-slate-500"
        >
          Editable Structured Brief
        </label>
        <textarea
          id="final-brief-editor"
          rows={18}
          value={briefText}
          onChange={(event) => onChange(event.target.value)}
          className="mt-2 block w-full rounded-lg border border-slate-300 bg-slate-50/50 px-4 py-3 font-mono text-xs leading-relaxed text-slate-900 focus:border-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-slate-900/10 sm:text-sm"
        />
      </div>
    </section>
  )
}

export default FinalBriefSection

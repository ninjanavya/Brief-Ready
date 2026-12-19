import { useEffect, useRef, useState } from 'react'
import {
  copyClientFollowUpMessage,
  formatClientFollowUpMessage,
  resolveClientMessageActionState,
} from '../utils/clientFollowUpMessage.js'
import {
  getPreservedResultsRetryHint,
  resolveSectionDisplayState,
} from '../utils/sectionGeneration.js'

const CLASSIFICATION_STYLES = {
  Unclear: {
    badgeClass: 'bg-amber-50 text-amber-800 ring-1 ring-inset ring-amber-600/20',
    cardClass: 'border-slate-200 border-l-4 border-l-amber-500 bg-white',
    targetLabel: 'Unclear requirement',
  },
  Missing: {
    badgeClass: 'bg-rose-50 text-rose-700 ring-1 ring-inset ring-rose-600/20',
    cardClass: 'border-rose-200/80 border-l-4 border-l-rose-400 bg-rose-50/20',
    targetLabel: 'Missing information',
  },
}

const PRIORITY_STYLES = {
  High: 'bg-rose-100 text-rose-800',
  Medium: 'bg-amber-100 text-amber-900',
  Low: 'bg-slate-100 text-slate-700',
}

function ClarificationsSection({
  hasActionableFindings,
  isLoading,
  error,
  clarifications,
  onGenerate,
}) {
  const questions = clarifications?.questions ?? null
  const display = resolveSectionDisplayState({
    items: questions,
    isLoading,
    error,
    canGenerate: hasActionableFindings,
  })
  const clientMessageAction = resolveClientMessageActionState({
    questions,
    isLoading,
  })
  const clientMessage = formatClientFollowUpMessage(questions)

  const [copyFeedback, setCopyFeedback] = useState({
    questionsRef: null,
    status: 'idle',
    error: '',
  })
  const copyStatus =
    copyFeedback.questionsRef === questions ? copyFeedback.status : 'idle'
  const copyError =
    copyFeedback.questionsRef === questions ? copyFeedback.error : ''

  const copyAttemptRef = useRef(0)
  const copyResetTimerRef = useRef(null)

  useEffect(() => {
    copyAttemptRef.current += 1
    if (copyResetTimerRef.current !== null) {
      clearTimeout(copyResetTimerRef.current)
      copyResetTimerRef.current = null
    }
  }, [questions])

  useEffect(() => {
    return () => {
      if (copyResetTimerRef.current !== null) {
        clearTimeout(copyResetTimerRef.current)
      }
    }
  }, [])

  async function handleCopyClientMessage() {
    if (clientMessageAction.disabled) {
      return
    }
    if (copyResetTimerRef.current !== null) {
      clearTimeout(copyResetTimerRef.current)
      copyResetTimerRef.current = null
    }

    const targetQuestions = questions
    const attemptId = ++copyAttemptRef.current
    const result = await copyClientFollowUpMessage({
      questions: targetQuestions,
      onStatusChange: (nextStatus) => {
        setCopyFeedback((current) => ({
          questionsRef: targetQuestions,
          status: nextStatus,
          error:
            nextStatus === 'copied'
              ? ''
              : current.questionsRef === targetQuestions
                ? current.error
                : '',
        }))
      },
      onErrorChange: (nextError) => {
        setCopyFeedback((current) => ({
          questionsRef: targetQuestions,
          status: current.questionsRef === targetQuestions ? current.status : 'idle',
          error: nextError,
        }))
      },
      isCurrentAttempt: () => copyAttemptRef.current === attemptId,
    })

    if (result.ok && copyAttemptRef.current === attemptId) {
      copyResetTimerRef.current = setTimeout(() => {
        if (copyAttemptRef.current === attemptId) {
          setCopyFeedback((current) =>
            current.questionsRef === targetQuestions
              ? { questionsRef: targetQuestions, status: 'idle', error: '' }
              : current,
          )
        }
      }, 2500)
    }
  }

  return (
    <section
      aria-labelledby="clarifications-heading"
      className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4">
        <div>
          <h2
            id="clarifications-heading"
            className="text-lg font-semibold text-slate-900"
          >
            Clarification Questions
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            Prioritized follow-up questions focused only on unclear and missing requirements.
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
              Generating Questions...
            </>
          ) : (
            'Generate Clarification Questions'
          )}
        </button>
      </div>

      {!hasActionableFindings && (
        <div className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50/70 px-4 py-3 text-sm text-emerald-800">
          All findings are confirmed with no unclear or missing items — no clarification questions are needed.
        </div>
      )}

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
          Generating prioritized clarification questions from unclear and missing findings...
        </div>
      )}

      {display.showError && (
        <div
          role="alert"
          className="mt-4 flex flex-wrap items-start justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
        >
          <div className="min-w-0 flex-1">
            <p className="font-semibold">Unable to generate clarification questions</p>
            <p className="mt-1">{error}</p>
            <p className="mt-1 text-xs text-rose-700">
              {getPreservedResultsRetryHint({
                sectionName: 'clarification questions',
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
          No clarification questions are needed for these findings.
        </div>
      )}

      {display.showItems && (
        <ol className="mt-5 space-y-4">
          {questions.map((item, index) => {
            const classStyle =
              CLASSIFICATION_STYLES[item.classification] ??
              CLASSIFICATION_STYLES.Unclear
            const priorityStyle =
              PRIORITY_STYLES[item.priority] ?? PRIORITY_STYLES.Medium

            return (
              <li
                key={`${item.target_requirement}-${index}`}
                className={`rounded-lg border p-4 ${classStyle.cardClass}`}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <p className="text-sm font-semibold leading-snug text-slate-900 sm:text-base">
                    <span className="mr-2 text-slate-400">#{index + 1}</span>
                    {item.question}
                  </p>
                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    <span
                      className={`rounded-md px-2 py-0.5 text-xs font-medium ${classStyle.badgeClass}`}
                    >
                      {classStyle.targetLabel}
                    </span>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${priorityStyle}`}
                    >
                      Priority: {item.priority}
                    </span>
                  </div>
                </div>

                <div className="mt-3 flex flex-wrap items-baseline gap-x-2 gap-y-1 text-xs text-slate-600">
                  <span className="font-semibold uppercase tracking-wide text-slate-500">
                    Target requirement:
                  </span>
                  <span className="font-medium text-slate-900">
                    {item.target_requirement}
                  </span>
                </div>

                <p className="mt-2 text-sm leading-relaxed text-slate-700">
                  <span className="font-medium text-slate-900">Why it matters: </span>
                  {item.reason}
                </p>
              </li>
            )
          })}
        </ol>
      )}

      {clientMessageAction.showButton && (
        <div className="mt-5 border-t border-slate-100 pt-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-slate-500">
              Ready-to-send client follow-up message containing all listed questions.
            </p>
            <div className="flex flex-wrap items-center gap-2.5">
              {copyStatus === 'copied' && (
                <span
                  role="status"
                  aria-live="polite"
                  className="rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700 ring-1 ring-inset ring-emerald-600/20"
                >
                  Copied!
                </span>
              )}
              <button
                type="button"
                onClick={handleCopyClientMessage}
                disabled={clientMessageAction.disabled}
                className="inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 disabled:cursor-not-allowed disabled:opacity-60"
              >
                Copy Client Message
              </button>
            </div>
          </div>

          {copyStatus === 'error' && (
            <div
              role="alert"
              className="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
            >
              <p className="font-semibold">Unable to copy client message</p>
              <p className="mt-1">{copyError}</p>
              <pre className="mt-2 select-all whitespace-pre-wrap break-words rounded border border-rose-200 bg-white p-3 font-sans text-xs leading-relaxed text-slate-800">
                {clientMessage}
              </pre>
            </div>
          )}
        </div>
      )}
    </section>
  )
}

export default ClarificationsSection

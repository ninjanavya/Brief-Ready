import { Fragment, useCallback, useEffect, useRef, useState } from 'react'
import ClarificationsSection from './components/ClarificationsSection.jsx'
import ConfirmDiscardDialog from './components/ConfirmDiscardDialog.jsx'
import DeliverablesSection from './components/DeliverablesSection.jsx'
import FinalBriefSection from './components/FinalBriefSection.jsx'
import FindingsGroup from './components/FindingsGroup.jsx'
import {
  buildFinalBrief,
  downloadBriefAsMarkdown,
} from './utils/buildFinalBrief.js'
import {
  HEALTH_CHECK_MAX_ATTEMPTS,
  HEALTH_CHECK_RETRY_DELAYS_MS,
  HEALTH_CHECK_TIMEOUT_MS,
  normalizeApiBaseUrl,
  postJsonWithHealthRecovery,
  probeBackendHealthOnce,
} from './utils/apiClient.js'
import {
  buildHighlightedSegments,
  resolveNextSelectedFinding,
} from './utils/highlightQuote.js'
import { executeSectionGeneration } from './utils/sectionGeneration.js'
import {
  CURATED_SAMPLE_REQUESTS,
  selectSampleRequest,
  triggerAnalyzeSubmission,
} from './utils/sampleRequests.js'

const CLASSIFICATION_ORDER = ['Confirmed', 'Unclear', 'Missing']
const MAX_PROJECT_REQUEST_LENGTH = 10000
const API_BASE_URL = normalizeApiBaseUrl(import.meta.env.VITE_API_BASE_URL)

function App() {
  const [backendStatus, setBackendStatus] = useState('loading')
  const [projectRequest, setProjectRequest] = useState('')
  const [isAnalyzing, setIsAnalyzing] = useState(false)
  const [error, setError] = useState('')
  const [analysis, setAnalysis] = useState(null)

  const [isGeneratingClarifications, setIsGeneratingClarifications] =
    useState(false)
  const [clarificationsError, setClarificationsError] = useState('')
  const [clarifications, setClarifications] = useState(null)

  const [isGeneratingDeliverables, setIsGeneratingDeliverables] =
    useState(false)
  const [deliverablesError, setDeliverablesError] = useState('')
  const [deliverables, setDeliverables] = useState(null)

  const [editedBriefText, setEditedBriefText] = useState(null)
  const [copyState, setCopyState] = useState(null)
  const [downloadState, setDownloadState] = useState(null)
  const [pendingDiscardAction, setPendingDiscardAction] = useState(null)
  const [selectedFinding, setSelectedFinding] = useState(null)

  const analysisEpochRef = useRef(0)
  const analyzeInFlightRef = useRef(false)
  const clarificationsRequestRef = useRef(0)
  const deliverablesRequestRef = useRef(0)
  const clarificationsInFlightRef = useRef(false)
  const deliverablesInFlightRef = useRef(false)
  const originalRequestRef = useRef(null)

  useEffect(() => {
    let isUnmounted = false
    let activeController = null
    let retryDelayId = null

    function waitForRetry(delayMs) {
      return new Promise((resolve) => {
        retryDelayId = setTimeout(() => {
          retryDelayId = null
          resolve()
        }, delayMs)
      })
    }

    async function checkHealth() {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        if (!isUnmounted) {
          setBackendStatus('disconnected')
        }
        return
      }

      for (let attempt = 1; attempt <= HEALTH_CHECK_MAX_ATTEMPTS; attempt += 1) {
        if (isUnmounted) {
          return
        }

        const controller = new AbortController()
        activeController = controller

        const result = await probeBackendHealthOnce({
          baseUrl: API_BASE_URL,
          timeoutMs: HEALTH_CHECK_TIMEOUT_MS,
          signal: controller.signal,
        })

        if (activeController === controller) {
          activeController = null
        }

        if (isUnmounted || result.aborted) {
          return
        }
        if (result.ok) {
          setBackendStatus('connected')
          return
        }
        if (attempt === HEALTH_CHECK_MAX_ATTEMPTS) {
          setBackendStatus('disconnected')
          return
        }

        const delayMs =
          HEALTH_CHECK_RETRY_DELAYS_MS[attempt - 1] ??
          HEALTH_CHECK_RETRY_DELAYS_MS[HEALTH_CHECK_RETRY_DELAYS_MS.length - 1]
        await waitForRetry(delayMs)
      }
    }

    function handleOffline() {
      if (!isUnmounted) {
        setBackendStatus('disconnected')
      }
    }

    function handleOnline() {
      if (!isUnmounted) {
        setBackendStatus('loading')
        checkHealth()
      }
    }

    checkHealth()
    window.addEventListener('offline', handleOffline)
    window.addEventListener('online', handleOnline)

    return () => {
      isUnmounted = true
      window.removeEventListener('offline', handleOffline)
      window.removeEventListener('online', handleOnline)
      if (retryDelayId !== null) {
        clearTimeout(retryDelayId)
        retryDelayId = null
      }
      activeController?.abort()
    }
  }, [])

  async function executeAnalyze() {
    if (analyzeInFlightRef.current) {
      return
    }
    analyzeInFlightRef.current = true

    const activeAnalysisId = ++analysisEpochRef.current
    clarificationsRequestRef.current += 1
    deliverablesRequestRef.current += 1
    clarificationsInFlightRef.current = false
    deliverablesInFlightRef.current = false

    setIsAnalyzing(true)
    setError('')
    setAnalysis(null)
    setSelectedFinding(null)
    setEditedBriefText(null)
    setIsGeneratingClarifications(false)
    setClarifications(null)
    setClarificationsError('')
    setIsGeneratingDeliverables(false)
    setDeliverables(null)
    setDeliverablesError('')
    setCopyState(null)
    setDownloadState(null)

    try {
      const data = await postJsonWithHealthRecovery({
        baseUrl: API_BASE_URL,
        path: '/api/analyze',
        payload: { project_request: projectRequest },
        onStatusChange: setBackendStatus,
      })

      if (analysisEpochRef.current !== activeAnalysisId) {
        return
      }

      if (
        typeof data?.project_request !== 'string' ||
        !Array.isArray(data?.findings)
      ) {
        throw new Error('Unexpected response format returned by /api/analyze.')
      }

      setAnalysis(data)
      setBackendStatus('connected')
    } catch (err) {
      if (analysisEpochRef.current === activeAnalysisId) {
        setError(err.message || 'Failed to analyze project request.')
      }
    } finally {
      if (analysisEpochRef.current === activeAnalysisId) {
        analyzeInFlightRef.current = false
        setIsAnalyzing(false)
      }
    }
  }

  async function runAnalyzeSubmission() {
    await triggerAnalyzeSubmission({
      projectRequest,
      maxLength: MAX_PROJECT_REQUEST_LENGTH,
      isAnalyzing,
      inFlightRef: analyzeInFlightRef,
      hasPendingDiscard: pendingDiscardAction !== null,
      hasManualBriefEdits: editedBriefText !== null,
      onRequireDiscardConfirm: () => setPendingDiscardAction('analyze'),
      onValidationError: (message) => setError(message),
      executeAnalyze,
    })
  }

  async function handleSubmit(event) {
    event.preventDefault()
    await runAnalyzeSubmission()
  }

  async function handleRetryAnalyze() {
    await runAnalyzeSubmission()
  }

  function handleSelectSample(sampleId) {
    selectSampleRequest({
      sampleId,
      isBusy: analyzeInFlightRef.current || isAnalyzing || pendingDiscardAction !== null,
      setProjectRequest,
      clearValidationError: () => {
        if (!analysis) {
          setError('')
        }
      },
    })
  }

  async function handleGenerateClarifications() {
    await executeSectionGeneration({
      analysis,
      canGenerate: hasActionableFindings,
      isGenerating: isGeneratingClarifications,
      inFlightRef: clarificationsInFlightRef,
      analysisEpochRef,
      requestRef: clarificationsRequestRef,
      endpointPath: '/api/clarifications',
      responseField: 'questions',
      fallbackErrorMessage: 'Failed to generate clarification questions.',
      requestJson: ({ path, payload, onStatusChange }) =>
        postJsonWithHealthRecovery({
          baseUrl: API_BASE_URL,
          path,
          payload,
          onStatusChange,
        }),
      setIsGenerating: setIsGeneratingClarifications,
      setError: setClarificationsError,
      setData: setClarifications,
      setBackendStatus,
    })
  }

  async function handleGenerateDeliverables() {
    await executeSectionGeneration({
      analysis,
      canGenerate: true,
      isGenerating: isGeneratingDeliverables,
      inFlightRef: deliverablesInFlightRef,
      analysisEpochRef,
      requestRef: deliverablesRequestRef,
      endpointPath: '/api/deliverables',
      responseField: 'deliverables',
      fallbackErrorMessage: 'Failed to generate deliverables checklist.',
      requestJson: ({ path, payload, onStatusChange }) =>
        postJsonWithHealthRecovery({
          baseUrl: API_BASE_URL,
          path,
          payload,
          onStatusChange,
        }),
      setIsGenerating: setIsGeneratingDeliverables,
      setError: setDeliverablesError,
      setData: setDeliverables,
      setBackendStatus,
    })
  }

  function handleBriefChange(nextText) {
    setEditedBriefText(nextText)
    setCopyState(null)
    setDownloadState(null)
  }

  function applyResetBrief() {
    if (!analysis) {
      return
    }
    setEditedBriefText(null)
    setCopyState(null)
    setDownloadState(null)
  }

  function handleResetBrief() {
    if (!analysis || pendingDiscardAction !== null) {
      return
    }
    if (editedBriefText !== null) {
      setPendingDiscardAction('sync')
      return
    }
    applyResetBrief()
  }

  const handleCancelDiscard = useCallback(() => {
    setPendingDiscardAction(null)
  }, [])

  async function handleConfirmDiscard() {
    const action = pendingDiscardAction
    if (!action) {
      return
    }
    setPendingDiscardAction(null)

    if (action === 'sync') {
      applyResetBrief()
      return
    }

    if (action === 'analyze' && !isAnalyzing) {
      await executeAnalyze()
    }
  }

  const handleSelectQuote = useCallback((candidate) => {
    setSelectedFinding((current) => resolveNextSelectedFinding(current, candidate))
  }, [])

  useEffect(() => {
    if (!selectedFinding || !originalRequestRef.current) {
      return
    }
    const firstMark = originalRequestRef.current.querySelector('mark')
    const scrollTarget = firstMark ?? originalRequestRef.current
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches
    scrollTarget.scrollIntoView({
      behavior: prefersReducedMotion ? 'auto' : 'smooth',
      block: 'nearest',
    })
  }, [selectedFinding])

  const generatedBrief = analysis
    ? buildFinalBrief({
        analysis,
        clarifications,
        deliverables,
      })
    : ''
  const hasManualBriefEdits = editedBriefText !== null
  const briefText = hasManualBriefEdits ? editedBriefText : generatedBrief

  async function handleCopyBrief() {
    setDownloadState(null)
    if (!navigator?.clipboard?.writeText) {
      setCopyState({
        status: 'error',
        message: 'Clipboard access is not available in this browser context.',
      })
      return
    }

    try {
      await navigator.clipboard.writeText(briefText)
      setCopyState({
        status: 'success',
        message: 'Final brief copied to clipboard.',
      })
    } catch (err) {
      setCopyState({
        status: 'error',
        message: err?.message || 'Clipboard write permission was denied.',
      })
    }
  }

  function handleDownloadMarkdown() {
    setCopyState(null)
    const result = downloadBriefAsMarkdown({
      briefText,
      analysis,
    })
    setDownloadState({
      status: result.ok ? 'success' : 'error',
      message: result.message,
    })
  }

  const groupedFindings = CLASSIFICATION_ORDER.reduce((acc, classification) => {
    acc[classification] = analysis
      ? analysis.findings.filter((item) => item.classification === classification)
      : []
    return acc
  }, {})

  const hasActionableFindings =
    groupedFindings.Unclear.length > 0 || groupedFindings.Missing.length > 0

  const hasUnresolvedItems =
    hasActionableFindings ||
    Boolean(
      deliverables?.deliverables?.some(
        (item) =>
          item.requires_confirmation || item.status === 'Requires Confirmation',
      ),
    )

  const highlightResult =
    analysis && selectedFinding
      ? buildHighlightedSegments(analysis.project_request, selectedFinding.quote)
      : null

  const highlightMarkClass =
    selectedFinding?.classification === 'Unclear'
      ? 'rounded-sm bg-amber-200/80 text-slate-900 ring-1 ring-amber-500/40'
      : 'rounded-sm bg-emerald-200/80 text-slate-900 ring-1 ring-emerald-500/40'

  const healthLabel =
    backendStatus === 'connected'
      ? 'Backend Connected'
      : backendStatus === 'disconnected'
        ? 'Backend Disconnected'
        : 'Checking backend...'

  const healthClass =
    backendStatus === 'connected'
      ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
      : backendStatus === 'disconnected'
        ? 'border-rose-200 bg-rose-50 text-rose-700'
        : 'border-slate-200 bg-slate-100 text-slate-600'

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <div>
            <h1 className="text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">
              BriefReady
            </h1>
            <p className="text-sm text-slate-600">
              Extract confirmed, unclear, and missing requirements from a project request.
            </p>
          </div>
          <span
            className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-medium ${healthClass}`}
          >
            {healthLabel}
          </span>
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-6 px-4 py-8 sm:px-6">
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <label
                  htmlFor="project-request"
                  className="block text-sm font-semibold text-slate-900"
                >
                  Client Project Request
                </label>
                <span
                  className={`text-xs font-medium ${
                    projectRequest.length >= MAX_PROJECT_REQUEST_LENGTH
                      ? 'text-rose-700'
                      : projectRequest.length >= MAX_PROJECT_REQUEST_LENGTH * 0.9
                        ? 'text-amber-700'
                        : 'text-slate-500'
                  }`}
                >
                  {projectRequest.length.toLocaleString()} /{' '}
                  {MAX_PROJECT_REQUEST_LENGTH.toLocaleString()} characters
                </span>
              </div>
              <p className="mt-1 text-sm text-slate-600">
                Paste the raw message, email, or brief below to analyze what is clear, vague, or missing.
              </p>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <span className="text-xs font-medium text-slate-500">
                  Try a sample:
                </span>
                {CURATED_SAMPLE_REQUESTS.map((sample) => (
                  <button
                    key={sample.id}
                    type="button"
                    onClick={() => handleSelectSample(sample.id)}
                    disabled={isAnalyzing || pendingDiscardAction !== null}
                    className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 transition hover:border-slate-300 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {sample.label}
                  </button>
                ))}
              </div>
              <textarea
                id="project-request"
                name="project_request"
                rows={6}
                maxLength={MAX_PROJECT_REQUEST_LENGTH}
                value={projectRequest}
                onChange={(event) => setProjectRequest(event.target.value)}
                placeholder="Paste a project request here..."
                className="mt-3 block w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm leading-relaxed text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/10"
              />
              <p className="mt-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs leading-relaxed text-slate-600">
                <span className="font-semibold text-slate-700">Privacy notice:</span>{' '}
                Submitted project requests are sent to Google&apos;s Gemini API for AI processing. Do not submit passwords, confidential client information, or sensitive personal data. BriefReady does not currently provide persistent project storage.
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-xs text-slate-500">
                Every confirmed and unclear item is grounded to an exact quote from your text.
              </span>
              <button
                type="submit"
                disabled={isAnalyzing || pendingDiscardAction !== null}
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isAnalyzing ? (
                  <>
                    <span
                      aria-hidden="true"
                      className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white"
                    />
                    Analyzing...
                  </>
                ) : (
                  'Generate Brief'
                )}
              </button>
            </div>
          </form>
        </section>

        {isAnalyzing && (
          <div
            role="status"
            aria-live="polite"
            className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white px-5 py-4 text-sm text-slate-700 shadow-xs"
          >
            <span
              aria-hidden="true"
              className="h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-slate-300 border-t-slate-900"
            />
            Analyzing project request and verifying exact supporting quotes...
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-5 py-4 text-sm text-rose-800"
          >
            <div className="min-w-0 flex-1">
              <p className="font-semibold">Unable to generate brief</p>
              <p className="mt-1">{error}</p>
            </div>
            {projectRequest.trim().length > 0 &&
              projectRequest.length <= MAX_PROJECT_REQUEST_LENGTH && (
                <button
                  type="button"
                  onClick={handleRetryAnalyze}
                  disabled={isAnalyzing || pendingDiscardAction !== null}
                  className="shrink-0 rounded-md border border-rose-300 bg-white px-3 py-1.5 text-xs font-semibold text-rose-800 transition hover:bg-rose-100 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  Retry
                </button>
              )}
          </div>
        )}

        {analysis && (
          <div className="space-y-6">
            <section
              aria-labelledby="original-request-heading"
              className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2
                  id="original-request-heading"
                  className="text-base font-semibold text-slate-900"
                >
                  Original Request
                </h2>
                <div className="flex flex-wrap items-center gap-2 text-xs font-medium">
                  <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-emerald-700 ring-1 ring-inset ring-emerald-600/20">
                    Confirmed: {groupedFindings.Confirmed.length}
                  </span>
                  <span className="rounded-full bg-amber-50 px-2.5 py-1 text-amber-800 ring-1 ring-inset ring-amber-600/20">
                    Unclear: {groupedFindings.Unclear.length}
                  </span>
                  <span className="rounded-full bg-rose-50 px-2.5 py-1 text-rose-700 ring-1 ring-inset ring-rose-600/20">
                    Missing: {groupedFindings.Missing.length}
                  </span>
                </div>
              </div>
              <p
                ref={originalRequestRef}
                className="mt-3 whitespace-pre-wrap rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-sm leading-relaxed text-slate-800"
              >
                {highlightResult
                  ? highlightResult.segments.map((segment, index) =>
                      segment.highlighted ? (
                        <mark key={index} className={highlightMarkClass}>
                          {segment.text}
                        </mark>
                      ) : (
                        <Fragment key={index}>{segment.text}</Fragment>
                      ),
                    )
                  : analysis.project_request}
              </p>

              {selectedFinding && highlightResult && (
                <div
                  role="status"
                  aria-live="polite"
                  className={`mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs ${
                    highlightResult.hasMatch
                      ? 'border-slate-200 bg-slate-50 text-slate-700'
                      : 'border-amber-200 bg-amber-50 text-amber-800'
                  }`}
                >
                  {highlightResult.hasMatch ? (
                    <span>
                      Highlighting{' '}
                      <span className="font-semibold text-slate-900">
                        {highlightResult.matchCount}
                      </span>{' '}
                      exact{' '}
                      {highlightResult.matchCount === 1 ? 'match' : 'matches'} for{' '}
                      <span className="font-semibold text-slate-900">
                        {selectedFinding.requirement}
                      </span>
                      .
                    </span>
                  ) : (
                    <span>
                      No exact match found in the original request for{' '}
                      <span className="font-mono font-semibold">
                        &ldquo;{selectedFinding.quote}&rdquo;
                      </span>
                      .
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => setSelectedFinding(null)}
                    className="cursor-pointer rounded border border-slate-300 bg-white px-2 py-0.5 font-medium text-slate-700 transition hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900"
                  >
                    Clear highlight
                  </button>
                </div>
              )}
            </section>

            {CLASSIFICATION_ORDER.map((classification) => (
              <FindingsGroup
                key={classification}
                classification={classification}
                findings={groupedFindings[classification]}
                selectedFindingKey={selectedFinding?.key ?? null}
                onSelectQuote={handleSelectQuote}
              />
            ))}

            <ClarificationsSection
              hasActionableFindings={hasActionableFindings}
              isLoading={isGeneratingClarifications}
              error={clarificationsError}
              clarifications={clarifications}
              onGenerate={handleGenerateClarifications}
            />

            <DeliverablesSection
              isLoading={isGeneratingDeliverables}
              error={deliverablesError}
              deliverables={deliverables}
              onGenerate={handleGenerateDeliverables}
            />

            <FinalBriefSection
              briefText={briefText}
              hasManualEdits={hasManualBriefEdits}
              hasUnresolvedItems={hasUnresolvedItems}
              copyState={copyState}
              downloadState={downloadState}
              onChange={handleBriefChange}
              onCopy={handleCopyBrief}
              onDownloadMarkdown={handleDownloadMarkdown}
              onReset={handleResetBrief}
            />
          </div>
        )}
      </main>

      <ConfirmDiscardDialog
        action={pendingDiscardAction}
        onCancel={handleCancelDiscard}
        onConfirm={handleConfirmDiscard}
      />
    </div>
  )
}

export default App

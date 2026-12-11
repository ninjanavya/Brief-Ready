import { useCallback, useEffect, useRef, useState } from 'react'
import ClarificationsSection from './components/ClarificationsSection.jsx'
import ConfirmDiscardDialog from './components/ConfirmDiscardDialog.jsx'
import DeliverablesSection from './components/DeliverablesSection.jsx'
import FinalBriefSection from './components/FinalBriefSection.jsx'
import FindingsGroup from './components/FindingsGroup.jsx'
import { buildFinalBrief } from './utils/buildFinalBrief.js'

const CLASSIFICATION_ORDER = ['Confirmed', 'Unclear', 'Missing']
const MAX_PROJECT_REQUEST_LENGTH = 10000
const HEALTH_CHECK_TIMEOUT_MS = 15000
const HEALTH_CHECK_MAX_ATTEMPTS = 4
const HEALTH_CHECK_RETRY_DELAYS_MS = [1500, 3000, 5000]
const API_REQUEST_TIMEOUT_MS = 100000
const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? '')
  .trim()
  .replace(/\/+$/, '')

function buildApiUrl(path) {
  return `${API_BASE_URL}${path}`
}

function formatErrorMessage(data, status) {
  if (typeof data?.detail === 'string' && data.detail.trim()) {
    return data.detail
  }
  if (Array.isArray(data?.detail) && data.detail.length > 0) {
    return data.detail.map((item) => item.msg || JSON.stringify(item)).join('; ')
  }
  if (status === 504) {
    return 'The request timed out on the server. Please try again.'
  }
  if (status === 502 || status === 503) {
    return 'The AI service is temporarily unavailable. Please try again shortly.'
  }
  return `Request failed with HTTP ${status}.`
}

async function postJson(path, payload) {
  const controller = new AbortController()
  const timeoutId = setTimeout(() => controller.abort(), API_REQUEST_TIMEOUT_MS)

  let response
  try {
    response = await fetch(buildApiUrl(path), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    })
  } catch (err) {
    if (err?.name === 'AbortError') {
      throw new Error('The request timed out. Please try again.')
    }
    throw new Error(
      'Unable to reach the server. Please check your connection and try again.',
    )
  } finally {
    clearTimeout(timeoutId)
  }

  let data = null
  try {
    data = await response.json()
  } catch {
    data = null
  }

  if (!response.ok) {
    throw new Error(formatErrorMessage(data, response.status))
  }

  return data
}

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
  const [pendingDiscardAction, setPendingDiscardAction] = useState(null)

  const analysisEpochRef = useRef(0)
  const clarificationsRequestRef = useRef(0)
  const deliverablesRequestRef = useRef(0)

  useEffect(() => {
    let isUnmounted = false
    let activeController = null
    let attemptTimeoutId = null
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
      for (let attempt = 1; attempt <= HEALTH_CHECK_MAX_ATTEMPTS; attempt += 1) {
        if (isUnmounted) {
          return
        }

        const controller = new AbortController()
        activeController = controller
        let timedOut = false
        attemptTimeoutId = setTimeout(() => {
          timedOut = true
          controller.abort()
        }, HEALTH_CHECK_TIMEOUT_MS)

        try {
          const response = await fetch(buildApiUrl('/api/health'), {
            signal: controller.signal,
          })
          if (!response.ok) {
            throw new Error(`HTTP ${response.status}`)
          }
          const data = await response.json()
          if (data?.status !== 'ok') {
            throw new Error('Unexpected health check status.')
          }
          if (!isUnmounted) {
            setBackendStatus('connected')
          }
          return
        } catch (err) {
          if (isUnmounted || (err?.name === 'AbortError' && !timedOut)) {
            return
          }
          if (attempt === HEALTH_CHECK_MAX_ATTEMPTS) {
            setBackendStatus((prev) =>
              prev === 'connected' ? prev : 'disconnected',
            )
            return
          }
        } finally {
          if (attemptTimeoutId !== null) {
            clearTimeout(attemptTimeoutId)
            attemptTimeoutId = null
          }
          if (activeController === controller) {
            activeController = null
          }
        }

        const delayMs =
          HEALTH_CHECK_RETRY_DELAYS_MS[attempt - 1] ??
          HEALTH_CHECK_RETRY_DELAYS_MS[HEALTH_CHECK_RETRY_DELAYS_MS.length - 1]
        await waitForRetry(delayMs)
      }
    }

    checkHealth()

    return () => {
      isUnmounted = true
      if (attemptTimeoutId !== null) {
        clearTimeout(attemptTimeoutId)
        attemptTimeoutId = null
      }
      if (retryDelayId !== null) {
        clearTimeout(retryDelayId)
        retryDelayId = null
      }
      activeController?.abort()
    }
  }, [])

  async function executeAnalyze() {
    const activeAnalysisId = ++analysisEpochRef.current
    clarificationsRequestRef.current += 1
    deliverablesRequestRef.current += 1

    setIsAnalyzing(true)
    setError('')
    setAnalysis(null)
    setEditedBriefText(null)
    setIsGeneratingClarifications(false)
    setClarifications(null)
    setClarificationsError('')
    setIsGeneratingDeliverables(false)
    setDeliverables(null)
    setDeliverablesError('')
    setCopyState(null)

    try {
      const data = await postJson('/api/analyze', {
        project_request: projectRequest,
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
        setIsAnalyzing(false)
      }
    }
  }

  async function handleSubmit(event) {
    event.preventDefault()

    if (isAnalyzing || pendingDiscardAction !== null) {
      return
    }

    if (!projectRequest.trim()) {
      setError('Please enter or paste a project request before generating a brief.')
      return
    }

    if (projectRequest.length > MAX_PROJECT_REQUEST_LENGTH) {
      setError(
        `Project request must be ${MAX_PROJECT_REQUEST_LENGTH.toLocaleString()} characters or fewer.`,
      )
      return
    }

    if (editedBriefText !== null) {
      setPendingDiscardAction('analyze')
      return
    }

    await executeAnalyze()
  }

  async function handleGenerateClarifications() {
    if (!analysis) {
      return
    }

    const activeAnalysisId = analysisEpochRef.current
    const requestId = ++clarificationsRequestRef.current

    setIsGeneratingClarifications(true)
    setClarificationsError('')

    try {
      const data = await postJson('/api/clarifications', {
        project_request: analysis.project_request,
        findings: analysis.findings,
      })

      if (
        analysisEpochRef.current !== activeAnalysisId ||
        clarificationsRequestRef.current !== requestId
      ) {
        return
      }

      if (!Array.isArray(data?.questions)) {
        throw new Error(
          'Unexpected response format returned by /api/clarifications.',
        )
      }

      setClarifications(data)
      setBackendStatus('connected')
    } catch (err) {
      if (
        analysisEpochRef.current === activeAnalysisId &&
        clarificationsRequestRef.current === requestId
      ) {
        setClarificationsError(
          err.message || 'Failed to generate clarification questions.',
        )
      }
    } finally {
      if (
        analysisEpochRef.current === activeAnalysisId &&
        clarificationsRequestRef.current === requestId
      ) {
        setIsGeneratingClarifications(false)
      }
    }
  }

  async function handleGenerateDeliverables() {
    if (!analysis) {
      return
    }

    const activeAnalysisId = analysisEpochRef.current
    const requestId = ++deliverablesRequestRef.current

    setIsGeneratingDeliverables(true)
    setDeliverablesError('')

    try {
      const data = await postJson('/api/deliverables', {
        project_request: analysis.project_request,
        findings: analysis.findings,
      })

      if (
        analysisEpochRef.current !== activeAnalysisId ||
        deliverablesRequestRef.current !== requestId
      ) {
        return
      }

      if (!Array.isArray(data?.deliverables)) {
        throw new Error(
          'Unexpected response format returned by /api/deliverables.',
        )
      }

      setDeliverables(data)
      setBackendStatus('connected')
    } catch (err) {
      if (
        analysisEpochRef.current === activeAnalysisId &&
        deliverablesRequestRef.current === requestId
      ) {
        setDeliverablesError(
          err.message || 'Failed to generate deliverables checklist.',
        )
      }
    } finally {
      if (
        analysisEpochRef.current === activeAnalysisId &&
        deliverablesRequestRef.current === requestId
      ) {
        setIsGeneratingDeliverables(false)
      }
    }
  }

  function handleBriefChange(nextText) {
    setEditedBriefText(nextText)
    setCopyState(null)
  }

  function applyResetBrief() {
    if (!analysis) {
      return
    }
    setEditedBriefText(null)
    setCopyState(null)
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
            className="rounded-xl border border-rose-200 bg-rose-50 px-5 py-4 text-sm text-rose-800"
          >
            <p className="font-semibold">Unable to generate brief</p>
            <p className="mt-1">{error}</p>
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
              <p className="mt-3 whitespace-pre-wrap rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-sm leading-relaxed text-slate-800">
                {analysis.project_request}
              </p>
            </section>

            {CLASSIFICATION_ORDER.map((classification) => (
              <FindingsGroup
                key={classification}
                classification={classification}
                findings={groupedFindings[classification]}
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
              onChange={handleBriefChange}
              onCopy={handleCopyBrief}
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

import { useEffect, useRef, useState } from 'react'
import ClarificationsSection from './components/ClarificationsSection.jsx'
import DeliverablesSection from './components/DeliverablesSection.jsx'
import FinalBriefSection from './components/FinalBriefSection.jsx'
import FindingsGroup from './components/FindingsGroup.jsx'
import { buildFinalBrief } from './utils/buildFinalBrief.js'

const CLASSIFICATION_ORDER = ['Confirmed', 'Unclear', 'Missing']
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
  return `Request failed with HTTP ${status}.`
}

async function postJson(path, payload) {
  const response = await fetch(buildApiUrl(path), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  })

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

  const analysisEpochRef = useRef(0)
  const clarificationsRequestRef = useRef(0)
  const deliverablesRequestRef = useRef(0)

  useEffect(() => {
    const controller = new AbortController()

    async function checkHealth() {
      try {
        const response = await fetch(buildApiUrl('/api/health'), {
          signal: controller.signal,
        })
        if (!response.ok) {
          throw new Error(`HTTP ${response.status}`)
        }
        const data = await response.json()
        setBackendStatus(data?.status === 'ok' ? 'connected' : 'disconnected')
      } catch (err) {
        if (err.name !== 'AbortError') {
          setBackendStatus('disconnected')
        }
      }
    }

    checkHealth()

    return () => controller.abort()
  }, [])

  async function handleSubmit(event) {
    event.preventDefault()

    if (!projectRequest.trim()) {
      setError('Please enter or paste a project request before generating a brief.')
      return
    }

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

  function handleResetBrief() {
    if (!analysis) {
      return
    }
    setEditedBriefText(null)
    setCopyState(null)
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
              <label
                htmlFor="project-request"
                className="block text-sm font-semibold text-slate-900"
              >
                Client Project Request
              </label>
              <p className="mt-1 text-sm text-slate-600">
                Paste the raw message, email, or brief below to analyze what is clear, vague, or missing.
              </p>
              <textarea
                id="project-request"
                name="project_request"
                rows={6}
                value={projectRequest}
                onChange={(event) => setProjectRequest(event.target.value)}
                placeholder="Paste a project request here..."
                className="mt-3 block w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm leading-relaxed text-slate-900 placeholder:text-slate-400 focus:border-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/10"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-xs text-slate-500">
                Every confirmed and unclear item is grounded to an exact quote from your text.
              </span>
              <button
                type="submit"
                disabled={isAnalyzing}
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
    </div>
  )
}

export default App

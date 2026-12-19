/**
 * Resolves consistent display and button-disabled state for generated sections
 * (Clarification Questions and Deliverables Checklist).
 */
export function resolveSectionDisplayState({
  items,
  isLoading,
  error,
  canGenerate = true,
}) {
  const hasItems = Array.isArray(items)
  return {
    buttonDisabled: Boolean(isLoading || !canGenerate),
    showLoading: Boolean(isLoading),
    showError: Boolean(error),
    hasExistingItems: hasItems && items.length > 0,
    showEmpty: hasItems && items.length === 0 && Boolean(canGenerate),
    showItems: hasItems && items.length > 0,
  }
}

/**
 * Returns reassuring manual-retry guidance when a section request fails,
 * confirming existing analysis/brief results remain intact.
 */
export function getPreservedResultsRetryHint({
  sectionName,
  hasExistingItems,
}) {
  if (hasExistingItems) {
    return `Your previous ${sectionName} and current brief remain intact. You can safely click Retry in a few seconds.`
  }
  return `Your current analysis and brief are preserved. You can safely click Retry in a few seconds.`
}

/**
 * Executes a single-click section generation request with synchronous in-flight
 * deduplication, stale-epoch guards, and immediate result/error state updates.
 */
export async function executeSectionGeneration({
  analysis,
  canGenerate = true,
  isGenerating,
  inFlightRef,
  analysisEpochRef,
  requestRef,
  endpointPath,
  responseField,
  fallbackErrorMessage,
  requestJson,
  setIsGenerating,
  setError,
  setData,
  setBackendStatus,
}) {
  if (!analysis || !canGenerate || isGenerating || inFlightRef.current) {
    return false
  }

  // Lock synchronously before awaiting so rapid double-clicks cannot increment
  // requestRef and discard the first in-flight response.
  inFlightRef.current = true
  const activeAnalysisId = analysisEpochRef.current
  const requestId = ++requestRef.current

  const isCurrentRequest = () =>
    analysisEpochRef.current === activeAnalysisId &&
    requestRef.current === requestId

  setIsGenerating(true)
  setError('')

  try {
    const data = await requestJson({
      path: endpointPath,
      payload: {
        project_request: analysis.project_request,
        findings: analysis.findings,
      },
      onStatusChange: setBackendStatus,
    })

    if (!isCurrentRequest()) {
      return false
    }

    if (!Array.isArray(data?.[responseField])) {
      throw new Error(
        `Unexpected response format returned by ${endpointPath}.`,
      )
    }

    setData(data)
    setBackendStatus?.('connected')
    return true
  } catch (err) {
    if (isCurrentRequest()) {
      setError(err?.message || fallbackErrorMessage)
    }
    return false
  } finally {
    if (isCurrentRequest()) {
      inFlightRef.current = false
      setIsGenerating(false)
    }
  }
}

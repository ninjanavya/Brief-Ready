export const CURATED_SAMPLE_REQUESTS = [
  {
    id: 'conflicting-ecommerce',
    label: 'Conflicting E-commerce Requirements',
    text: 'We want an online boutique store for selling handmade ceramics. Customers must sign in before viewing prices, yet anyone can browse the full catalog and check out completely anonymously without registering. Also update live inventory across devices while working 100% offline.',
  },
  {
    id: 'vague-portfolio',
    label: 'Vague Portfolio Request',
    text: 'I need a modern, ultra-clean portfolio website to showcase my architectural photography and let prospective clients reach out easily. It needs to feel super fast and impressive on mobile.',
  },
  {
    id: 'future-and-exclusion',
    label: 'Future Scope and Explicit Exclusion',
    text: 'Build a clinic web portal where patients can book appointments and download visit receipts using React and PostgreSQL. In a future phase, we might add automated SMS reminders and wearable sync. Explicitly out of scope: do not build a mobile app.',
  },
]

/**
 * Populates the project request field when the user intentionally clicks
 * a curated sample button, without ever initiating an API call.
 */
export function selectSampleRequest({
  sampleId,
  samples = CURATED_SAMPLE_REQUESTS,
  isBusy = false,
  setProjectRequest,
  clearValidationError,
}) {
  if (isBusy) {
    return { selected: false, sample: null }
  }

  const match = samples.find((item) => item.id === sampleId)
  if (!match) {
    return { selected: false, sample: null }
  }

  setProjectRequest(match.text)
  clearValidationError?.()
  return { selected: true, sample: match }
}

/**
 * Shared submission entry point for initial submit and Retry, reusing the
 * single executeAnalyze flow while keeping synchronous duplicate-click guards.
 */
export async function triggerAnalyzeSubmission({
  projectRequest,
  maxLength,
  isAnalyzing,
  inFlightRef,
  hasPendingDiscard = false,
  hasManualBriefEdits = false,
  onRequireDiscardConfirm,
  onValidationError,
  executeAnalyze,
}) {
  if (inFlightRef?.current || isAnalyzing || hasPendingDiscard) {
    return { started: false, reason: 'in_flight' }
  }

  if (typeof projectRequest !== 'string' || !projectRequest.trim()) {
    onValidationError?.(
      'Please enter or paste a project request before generating a brief.',
    )
    return { started: false, reason: 'empty' }
  }

  if (typeof maxLength === 'number' && projectRequest.length > maxLength) {
    onValidationError?.(
      `Project request must be ${maxLength.toLocaleString()} characters or fewer.`,
    )
    return { started: false, reason: 'too_long' }
  }

  if (hasManualBriefEdits) {
    onRequireDiscardConfirm?.()
    return { started: false, reason: 'confirm_discard' }
  }

  await executeAnalyze()
  return { started: true, reason: 'started' }
}

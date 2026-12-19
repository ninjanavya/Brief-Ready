import assert from 'node:assert/strict'
import test from 'node:test'

import {
  executeSectionGeneration,
  getPreservedResultsRetryHint,
  resolveSectionDisplayState,
} from './sectionGeneration.js'

function createControllerHarness({
  endpointPath = '/api/clarifications',
  responseField = 'questions',
  fallbackErrorMessage = 'Failed to generate.',
  canGenerate = true,
  requestJson,
} = {}) {
  const analysis = {
    project_request: 'Build a simple bakery website.',
    findings: [
      {
        requirement: 'Bakery website',
        classification: 'Confirmed',
        supporting_quote: 'bakery website',
        explanation: 'Explicitly requested.',
        evidence_status: 'verified',
      },
      {
        requirement: 'Simple scope',
        classification: 'Unclear',
        supporting_quote: 'simple',
        explanation: 'Features need definition.',
        evidence_status: 'verified',
      },
    ],
  }

  const state = {
    isGenerating: false,
    error: '',
    data: null,
    backendStatus: 'loading',
    canGenerate,
  }
  const inFlightRef = { current: false }
  const analysisEpochRef = { current: 1 }
  const requestRef = { current: 0 }

  function getDisplay() {
    return resolveSectionDisplayState({
      items: state.data?.[responseField] ?? null,
      isLoading: state.isGenerating,
      error: state.error,
      canGenerate: state.canGenerate,
    })
  }

  async function clickGenerate() {
    return executeSectionGeneration({
      analysis,
      canGenerate: state.canGenerate,
      isGenerating: state.isGenerating,
      inFlightRef,
      analysisEpochRef,
      requestRef,
      endpointPath,
      responseField,
      fallbackErrorMessage,
      requestJson,
      setIsGenerating: (next) => {
        state.isGenerating = next
      },
      setError: (next) => {
        state.error = next
      },
      setData: (next) => {
        state.data = next
      },
      setBackendStatus: (next) => {
        state.backendStatus = next
      },
    })
  }

  return {
    state,
    inFlightRef,
    analysisEpochRef,
    requestRef,
    getDisplay,
    clickGenerate,
  }
}

test('single click triggers one request, shows loading, immediately renders clarifications, and restores button', async () => {
  let resolveRequest
  let requestCount = 0

  const harness = createControllerHarness({
    endpointPath: '/api/clarifications',
    responseField: 'questions',
    requestJson: () => {
      requestCount += 1
      return new Promise((resolve) => {
        resolveRequest = resolve
      })
    },
  })

  const pendingRun = harness.clickGenerate()

  assert.equal(requestCount, 1)
  assert.equal(harness.state.isGenerating, true)
  assert.equal(harness.inFlightRef.current, true)
  assert.deepEqual(harness.getDisplay(), {
    buttonDisabled: true,
    showLoading: true,
    showError: false,
    hasExistingItems: false,
    showEmpty: false,
    showItems: false,
  })

  resolveRequest({
    questions: [
      {
        question: 'What pages are included in a simple site?',
        target_requirement: 'Simple scope',
        classification: 'Unclear',
        priority: 'High',
        why_it_matters: 'Defines initial scope.',
      },
    ],
  })

  const ok = await pendingRun
  assert.equal(ok, true)
  assert.equal(harness.state.isGenerating, false)
  assert.equal(harness.inFlightRef.current, false)
  assert.equal(harness.state.backendStatus, 'connected')
  assert.equal(harness.state.data.questions.length, 1)
  assert.deepEqual(harness.getDisplay(), {
    buttonDisabled: false,
    showLoading: false,
    showError: false,
    hasExistingItems: true,
    showEmpty: false,
    showItems: true,
  })
})

test('single click triggers one request, shows loading, immediately renders deliverables, and restores button', async () => {
  let resolveRequest
  let requestCount = 0

  const harness = createControllerHarness({
    endpointPath: '/api/deliverables',
    responseField: 'deliverables',
    requestJson: () => {
      requestCount += 1
      return new Promise((resolve) => {
        resolveRequest = resolve
      })
    },
  })

  const pendingRun = harness.clickGenerate()

  assert.equal(requestCount, 1)
  assert.equal(harness.state.isGenerating, true)
  assert.equal(harness.getDisplay().showLoading, true)
  assert.equal(harness.getDisplay().buttonDisabled, true)

  resolveRequest({
    deliverables: [
      {
        title: 'Responsive Bakery Website',
        description: 'Build core responsive bakery site pages.',
        status: 'Confirmed',
        based_on: ['bakery website'],
        requires_confirmation: false,
      },
    ],
  })

  const ok = await pendingRun
  assert.equal(ok, true)
  assert.equal(harness.state.isGenerating, false)
  assert.equal(harness.inFlightRef.current, false)
  assert.equal(harness.state.data.deliverables.length, 1)
  assert.deepEqual(harness.getDisplay(), {
    buttonDisabled: false,
    showLoading: false,
    showError: false,
    hasExistingItems: true,
    showEmpty: false,
    showItems: true,
  })
})

test('duplicate clicks while request is in flight are blocked and do not discard first response', async () => {
  let resolveFirstRequest
  let requestCount = 0

  const harness = createControllerHarness({
    endpointPath: '/api/deliverables',
    responseField: 'deliverables',
    requestJson: () => {
      requestCount += 1
      return new Promise((resolve) => {
        resolveFirstRequest = resolve
      })
    },
  })

  // Rapidly trigger twice before React can re-render disabled button state.
  const firstClick = harness.clickGenerate()
  const secondClick = harness.clickGenerate()

  assert.equal(await secondClick, false)
  assert.equal(requestCount, 1)
  assert.equal(harness.requestRef.current, 1)

  resolveFirstRequest({
    deliverables: [
      {
        title: 'Confirmed Deliverable',
        description: 'Grounded deliverable item.',
        status: 'Confirmed',
        based_on: ['bakery website'],
        requires_confirmation: false,
      },
    ],
  })

  assert.equal(await firstClick, true)
  assert.equal(harness.state.isGenerating, false)
  assert.equal(harness.inFlightRef.current, false)
  assert.equal(harness.state.data.deliverables.length, 1)
  assert.equal(harness.getDisplay().showItems, true)
})

test('API error renders error without needing a second click, restores button, and allows single-click retry', async () => {
  let attempt = 0

  const harness = createControllerHarness({
    endpointPath: '/api/clarifications',
    responseField: 'questions',
    fallbackErrorMessage: 'Failed to generate clarification questions.',
    requestJson: async () => {
      attempt += 1
      if (attempt === 1) {
        throw new Error('The AI service is temporarily unavailable due to high demand.')
      }
      return {
        questions: [
          {
            question: 'What is your launch deadline?',
            target_requirement: 'Simple scope',
            classification: 'Unclear',
            priority: 'Medium',
            why_it_matters: 'Sets delivery schedule.',
          },
        ],
      }
    },
  })

  const firstOk = await harness.clickGenerate()
  assert.equal(firstOk, false)
  assert.equal(harness.state.isGenerating, false)
  assert.equal(harness.inFlightRef.current, false)
  assert.match(harness.state.error, /temporarily unavailable/i)
  assert.deepEqual(harness.getDisplay(), {
    buttonDisabled: false,
    showLoading: false,
    showError: true,
    hasExistingItems: false,
    showEmpty: false,
    showItems: false,
  })

  const secondOk = await harness.clickGenerate()
  assert.equal(secondOk, true)
  assert.equal(attempt, 2)
  assert.equal(harness.state.error, '')
  assert.equal(harness.state.data.questions.length, 1)
  assert.deepEqual(harness.getDisplay(), {
    buttonDisabled: false,
    showLoading: false,
    showError: false,
    hasExistingItems: true,
    showEmpty: false,
    showItems: true,
  })
})

test('unexpected payload shape surfaces a validation error instead of silently hiding results', async () => {
  const harness = createControllerHarness({
    endpointPath: '/api/deliverables',
    responseField: 'deliverables',
    requestJson: async () => ({ unexpected: [] }),
  })

  const ok = await harness.clickGenerate()
  assert.equal(ok, false)
  assert.equal(harness.state.isGenerating, false)
  assert.equal(harness.inFlightRef.current, false)
  assert.match(
    harness.state.error,
    /Unexpected response format returned by \/api\/deliverables/,
  )
  assert.equal(harness.getDisplay().showError, true)
  assert.equal(harness.getDisplay().showItems, false)
})

test('resolveSectionDisplayState handles empty arrays consistently for both sections', () => {
  const emptyDeliverables = resolveSectionDisplayState({
    items: [],
    isLoading: false,
    error: '',
  })
  assert.equal(emptyDeliverables.showEmpty, true)
  assert.equal(emptyDeliverables.showItems, false)

  const emptyClarificationsNoActionable = resolveSectionDisplayState({
    items: [],
    isLoading: false,
    error: '',
    canGenerate: false,
  })
  assert.equal(emptyClarificationsNoActionable.buttonDisabled, true)
  assert.equal(emptyClarificationsNoActionable.showEmpty, false)
})

test('stale request finishing after analysis epoch reset does not overwrite state or release new lock', async () => {
  let resolveStaleRequest
  const harness = createControllerHarness({
    endpointPath: '/api/clarifications',
    responseField: 'questions',
    requestJson: () =>
      new Promise((resolve) => {
        resolveStaleRequest = resolve
      }),
  })

  const staleRun = harness.clickGenerate()

  // Simulate executeAnalyze resetting epoch and flags while old request is pending.
  harness.analysisEpochRef.current += 1
  harness.requestRef.current += 1
  harness.inFlightRef.current = false
  harness.state.isGenerating = false

  resolveStaleRequest({ questions: [{ question: 'Stale question' }] })
  const ok = await staleRun

  assert.equal(ok, false)
  assert.equal(harness.state.data, null)
  assert.equal(harness.state.error, '')
  assert.equal(harness.inFlightRef.current, false)
})

test('failed regeneration preserves prior deliverables and provides clear manual retry hint', async () => {
  let attempt = 0
  const harness = createControllerHarness({
    endpointPath: '/api/deliverables',
    responseField: 'deliverables',
    requestJson: async () => {
      attempt += 1
      if (attempt === 1) {
        return {
          deliverables: [
            {
              title: 'Bakery Website',
              description: 'Responsive site for the bakery.',
              status: 'Confirmed',
              based_on: ['bakery website'],
              requires_confirmation: false,
            },
          ],
        }
      }
      throw new Error(
        'The AI service is temporarily unavailable due to high demand. Please wait a few seconds and try again.',
      )
    },
  })

  assert.equal(await harness.clickGenerate(), true)
  assert.equal(await harness.clickGenerate(), false)

  const display = harness.getDisplay()
  assert.equal(display.showError, true)
  assert.equal(display.hasExistingItems, true)
  assert.equal(display.showItems, true)
  assert.equal(harness.state.data.deliverables.length, 1)
  assert.match(
    getPreservedResultsRetryHint({
      sectionName: 'deliverables checklist',
      hasExistingItems: display.hasExistingItems,
    }),
    /previous deliverables checklist and current brief remain intact.*Retry/i,
  )
  assert.match(
    getPreservedResultsRetryHint({
      sectionName: 'clarification questions',
      hasExistingItems: false,
    }),
    /current analysis and brief are preserved.*Retry/i,
  )
})

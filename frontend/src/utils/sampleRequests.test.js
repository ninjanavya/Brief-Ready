import assert from 'node:assert/strict'
import test from 'node:test'

import {
  CURATED_SAMPLE_REQUESTS,
  selectSampleRequest,
  triggerAnalyzeSubmission,
} from './sampleRequests.js'

test('exposes exactly 3 curated sample requests with required labels and realistic concise copy', () => {
  assert.deepEqual(
    CURATED_SAMPLE_REQUESTS.map((sample) => sample.label),
    [
      'Conflicting E-commerce Requirements',
      'Vague Portfolio Request',
      'Future Scope and Explicit Exclusion',
    ],
  )
  for (const sample of CURATED_SAMPLE_REQUESTS) {
    assert.ok(sample.text.trim().length > 40)
    assert.ok(sample.text.length < 400)
  }
})

test('selecting each curated sample populates the exact text without triggering any API call', () => {
  const originalFetch = globalThis.fetch
  let fetchCalls = 0
  globalThis.fetch = async () => {
    fetchCalls += 1
    throw new Error('Selecting a sample must not call the API')
  }

  let projectRequest = ''
  let validationError = 'Please enter or paste a project request before generating a brief.'

  try {
    for (const sample of CURATED_SAMPLE_REQUESTS) {
      const result = selectSampleRequest({
        sampleId: sample.id,
        setProjectRequest: (next) => {
          projectRequest = next
        },
        clearValidationError: () => {
          validationError = ''
        },
      })

      assert.equal(result.selected, true)
      assert.equal(projectRequest, sample.text)
      assert.equal(validationError, '')
      assert.equal(fetchCalls, 0)
    }
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('manual editing remains possible after sample selection and existing user text is not overwritten unless intentionally clicked', () => {
  let projectRequest = 'Custom client email drafted by user.'

  // Unknown or ignored non-selection calls leave user text untouched.
  const ignored = selectSampleRequest({
    sampleId: 'non-existent',
    setProjectRequest: (next) => {
      projectRequest = next
    },
  })
  assert.equal(ignored.selected, false)
  assert.equal(projectRequest, 'Custom client email drafted by user.')

  // Intentional click selects sample.
  const selected = selectSampleRequest({
    sampleId: 'vague-portfolio',
    setProjectRequest: (next) => {
      projectRequest = next
    },
  })
  assert.equal(selected.selected, true)
  assert.equal(projectRequest, CURATED_SAMPLE_REQUESTS[1].text)

  // User manually appends edits afterward; state retains edits cleanly.
  const edited = `${projectRequest} Target budget is $4,000.`
  projectRequest = edited
  assert.match(projectRequest, /Target budget is \$4,000\./)

  // Busy guard refuses overwriting while analysis is in flight.
  const blockedWhileBusy = selectSampleRequest({
    sampleId: 'conflicting-ecommerce',
    isBusy: true,
    setProjectRequest: (next) => {
      projectRequest = next
    },
  })
  assert.equal(blockedWhileBusy.selected, false)
  assert.equal(projectRequest, edited)
})

test('retry reuses the single executeAnalyze flow, preserves original request text, and blocks duplicate clicks', async () => {
  const sampleText = CURATED_SAMPLE_REQUESTS[2].text
  const state = {
    projectRequest: sampleText,
    isAnalyzing: false,
    error: '',
    analysis: null,
  }
  const inFlightRef = { current: false }
  const submittedRequests = []
  let attempt = 0
  let releaseSecondCall

  async function executeAnalyze() {
    if (inFlightRef.current) {
      return
    }
    inFlightRef.current = true
    state.isAnalyzing = true
    state.error = ''
    attempt += 1
    submittedRequests.push(state.projectRequest)

    try {
      if (attempt === 1) {
        throw new Error('The AI service is temporarily unavailable due to high demand.')
      }
      await new Promise((resolve) => {
        releaseSecondCall = resolve
      })
      state.analysis = {
        project_request: state.projectRequest,
        findings: [],
      }
    } catch (err) {
      state.error = err.message
    } finally {
      inFlightRef.current = false
      state.isAnalyzing = false
    }
  }

  // Initial submit fails transiently; original request text must remain preserved.
  const firstRun = await triggerAnalyzeSubmission({
    projectRequest: state.projectRequest,
    maxLength: 10000,
    isAnalyzing: state.isAnalyzing,
    inFlightRef,
    onValidationError: (msg) => {
      state.error = msg
    },
    executeAnalyze,
  })
  assert.equal(firstRun.started, true)
  assert.equal(state.projectRequest, sampleText)
  assert.match(state.error, /temporarily unavailable/i)
  assert.equal(submittedRequests.length, 1)

  // Retry kicks off while rapid duplicate Retry click is blocked synchronously.
  const retryPromise = triggerAnalyzeSubmission({
    projectRequest: state.projectRequest,
    maxLength: 10000,
    isAnalyzing: state.isAnalyzing,
    inFlightRef,
    onValidationError: (msg) => {
      state.error = msg
    },
    executeAnalyze,
  })
  const duplicateRetry = await triggerAnalyzeSubmission({
    projectRequest: state.projectRequest,
    maxLength: 10000,
    isAnalyzing: state.isAnalyzing,
    inFlightRef,
    onValidationError: (msg) => {
      state.error = msg
    },
    executeAnalyze,
  })

  assert.equal(duplicateRetry.started, false)
  assert.equal(duplicateRetry.reason, 'in_flight')
  assert.equal(state.isAnalyzing, true)
  assert.equal(submittedRequests.length, 2)
  assert.equal(submittedRequests[1], sampleText)

  releaseSecondCall()
  const retryResult = await retryPromise
  assert.equal(retryResult.started, true)
  assert.equal(state.isAnalyzing, false)
  assert.equal(state.error, '')
  assert.equal(state.analysis?.project_request, sampleText)
})

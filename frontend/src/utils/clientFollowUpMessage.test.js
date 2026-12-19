import assert from 'node:assert/strict'
import test from 'node:test'

import {
  copyClientFollowUpMessage,
  formatClientFollowUpMessage,
  resolveClientMessageActionState,
} from './clientFollowUpMessage.js'

test('formatClientFollowUpMessage produces exact client template preserving order, wording, and hiding metadata', () => {
  const questions = [
    {
      question: 'Which CMS or framework would you prefer for the website (e.g., Next.js, WordPress)?',
      target_requirement: 'Technology stack',
      classification: 'Missing',
      priority: 'High',
      reason: 'Determines architecture and hosting requirements.',
    },
    {
      question: 'What target load-time or "super fast" benchmark defines acceptance?',
      target_requirement: 'Performance benchmark',
      classification: 'Unclear',
      priority: 'Medium',
      reason: 'Clarifies performance acceptance criteria.',
    },
    {
      question: 'What is your estimated budget range & target launch date?',
      target_requirement: 'Project timeline and budget',
      classification: 'Missing',
      priority: 'Low',
      reason: 'Guides phasing decisions.',
    },
  ]

  const formatted = formatClientFollowUpMessage(questions)
  assert.equal(
    formatted,
    [
      'Hi,',
      '',
      "Thank you for sharing your project requirements. Before we proceed, I'd like to clarify a few points to ensure we're aligned on the scope and expectations.",
      '',
      '1. Which CMS or framework would you prefer for the website (e.g., Next.js, WordPress)?',
      '2. What target load-time or "super fast" benchmark defines acceptance?',
      '3. What is your estimated budget range & target launch date?',
      '',
      'Your answers will help us define the project scope more accurately.',
      '',
      'Looking forward to your response.',
      '',
      'Best regards',
    ].join('\n'),
  )

  // Internal metadata must never leak into the client message.
  assert.equal(formatted.includes('Priority'), false)
  assert.equal(formatted.includes('Technology stack'), false)
  assert.equal(formatted.includes('Determines architecture'), false)
})

test('resolveClientMessageActionState hides button when questions are null or empty and disables during loading', () => {
  assert.deepEqual(
    resolveClientMessageActionState({ questions: null, isLoading: false }),
    { showButton: false, disabled: true },
  )
  assert.deepEqual(
    resolveClientMessageActionState({ questions: [], isLoading: false }),
    { showButton: false, disabled: true },
  )
  assert.deepEqual(
    resolveClientMessageActionState({
      questions: [{ question: 'What is your timeline?' }],
      isLoading: true,
    }),
    { showButton: true, disabled: true },
  )
  assert.deepEqual(
    resolveClientMessageActionState({
      questions: [{ question: 'What is your timeline?' }],
      isLoading: false,
    }),
    { showButton: true, disabled: false },
  )
})

test('copyClientFollowUpMessage reports copied only after async clipboard write resolves and triggers no fetch', async () => {
  const originalFetch = globalThis.fetch
  let fetchCalls = 0
  globalThis.fetch = async () => {
    fetchCalls += 1
    throw new Error('Must not make network requests')
  }

  let status = 'idle'
  let error = ''
  let writtenText = null
  let resolveWrite

  const questions = [
    { question: 'Will customers pay via Stripe Checkout or invoice?' },
    { question: 'Do you need multilingual content support at launch?' },
  ]

  try {
    const pendingCopy = copyClientFollowUpMessage({
      questions,
      writeText: (text) => {
        writtenText = text
        return new Promise((resolve) => {
          resolveWrite = resolve
        })
      },
      onStatusChange: (next) => {
        status = next
      },
      onErrorChange: (next) => {
        error = next
      },
    })

    // Status must NOT be reported before clipboard write resolves.
    assert.equal(status, 'idle')
    assert.equal(writtenText, formatClientFollowUpMessage(questions))

    resolveWrite()
    const result = await pendingCopy

    assert.equal(result.ok, true)
    assert.equal(status, 'copied')
    assert.equal(error, '')
    assert.equal(fetchCalls, 0)
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('copyClientFollowUpMessage surfaces clear error on clipboard rejection or missing API and preserves message', async () => {
  const questions = [{ question: 'What hosting provider will be used?' }]
  const expectedMessage = formatClientFollowUpMessage(questions)

  let status = 'idle'
  let error = ''
  const rejected = await copyClientFollowUpMessage({
    questions,
    writeText: async () => {
      throw new Error('Clipboard permission denied.')
    },
    onStatusChange: (next) => {
      status = next
    },
    onErrorChange: (next) => {
      error = next
    },
  })

  assert.equal(rejected.ok, false)
  assert.equal(rejected.message, expectedMessage)
  assert.equal(status, 'error')
  assert.match(error, /Clipboard permission denied\./)

  let missingStatus = 'idle'
  let missingError = ''
  const unavailable = await copyClientFollowUpMessage({
    questions,
    writeText: undefined,
    onStatusChange: (next) => {
      missingStatus = next
    },
    onErrorChange: (next) => {
      missingError = next
    },
  })

  assert.equal(unavailable.ok, false)
  assert.equal(unavailable.message, expectedMessage)
  assert.equal(missingStatus, 'error')
  assert.match(missingError, /select and copy the message below manually/i)
})

test('updated questions produce an updated message and stale copy attempts do not overwrite state', async () => {
  const firstQuestions = [{ question: 'Initial question one?' }]
  const secondQuestions = [
    { question: 'Updated question alpha?' },
    { question: 'Updated question beta?' },
  ]

  let rejectOldWrite
  let currentAttempt = 1
  let status = 'idle'
  let error = ''

  const staleCopyPromise = copyClientFollowUpMessage({
    questions: firstQuestions,
    writeText: () =>
      new Promise((_, reject) => {
        rejectOldWrite = reject
      }),
    onStatusChange: (next) => {
      status = next
    },
    onErrorChange: (next) => {
      error = next
    },
    isCurrentAttempt: () => currentAttempt === 1,
  })

  // Questions update before the old clipboard attempt finishes.
  currentAttempt = 2
  rejectOldWrite(new Error('Stale clipboard error'))
  await staleCopyPromise
  assert.equal(status, 'idle')
  assert.equal(error, '')

  let copiedPayload = ''
  const freshResult = await copyClientFollowUpMessage({
    questions: secondQuestions,
    writeText: async (text) => {
      copiedPayload = text
    },
    onStatusChange: (next) => {
      status = next
    },
    onErrorChange: (next) => {
      error = next
    },
    isCurrentAttempt: () => currentAttempt === 2,
  })

  assert.equal(freshResult.ok, true)
  assert.equal(status, 'copied')
  assert.match(copiedPayload, /1\. Updated question alpha\?\n2\. Updated question beta\?/)
  assert.equal(copiedPayload.includes('Initial question one?'), false)
})

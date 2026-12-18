import assert from 'node:assert/strict'
import test from 'node:test'

import {
  buildHighlightedSegments,
  findExactQuoteRanges,
  isFindingQuoteClickable,
  resolveNextSelectedFinding,
} from './highlightQuote.js'

test('exact case-sensitive matching highlights only exact match and preserves whitespace/newlines', () => {
  const original =
    'Line 1:\n  Build a Portfolio website, not a portfolio Website.\nLine 3!'
  const quote = 'Portfolio website'

  const result = buildHighlightedSegments(original, quote)

  assert.equal(result.hasMatch, true)
  assert.equal(result.matchCount, 1)
  assert.deepEqual(result.segments, [
    { text: 'Line 1:\n  Build a ', highlighted: false },
    { text: 'Portfolio website', highlighted: true },
    { text: ', not a portfolio Website.\nLine 3!', highlighted: false },
  ])
  assert.equal(
    result.segments.map((segment) => segment.text).join(''),
    original,
  )
})

test('repeated occurrences highlight every exact match while preserving original text', () => {
  const original = 'Add auth now; later review auth and authflow.'
  const quote = 'auth'

  const result = buildHighlightedSegments(original, quote)

  assert.equal(result.hasMatch, true)
  assert.equal(result.matchCount, 3)
  assert.deepEqual(
    result.segments.filter((segment) => segment.highlighted),
    [
      { text: 'auth', highlighted: true },
      { text: 'auth', highlighted: true },
      { text: 'auth', highlighted: true },
    ],
  )
  assert.equal(
    result.segments.map((segment) => segment.text).join(''),
    original,
  )
})

test('overlapping matches merge into flat disjoint segments without duplicating characters', () => {
  const original = 'prefix abababa suffix'
  const quote = 'aba'

  const ranges = findExactQuoteRanges(original, quote)
  assert.deepEqual(ranges, [
    { start: 7, end: 10 },
    { start: 9, end: 12 },
    { start: 11, end: 14 },
  ])

  const result = buildHighlightedSegments(original, quote)
  assert.equal(result.hasMatch, true)
  assert.equal(result.matchCount, 3)
  assert.deepEqual(result.segments, [
    { text: 'prefix ', highlighted: false },
    { text: 'abababa', highlighted: true },
    { text: ' suffix', highlighted: false },
  ])
  assert.equal(
    result.segments.map((segment) => segment.text).join(''),
    original,
  )
})

test('adjacent non-overlapping matches stay separate flat segments and preserve text', () => {
  const original = 'foofoo'
  const result = buildHighlightedSegments(original, 'foo')

  assert.equal(result.hasMatch, true)
  assert.equal(result.matchCount, 2)
  assert.deepEqual(result.segments, [
    { text: 'foo', highlighted: true },
    { text: 'foo', highlighted: true },
  ])
  assert.equal(
    result.segments.map((segment) => segment.text).join(''),
    original,
  )
})

test('no exact match returns fallback state without highlighting approximate text', () => {
  const original = 'Build a modern portfolio website.'

  for (const quote of ['Modern', 'portfolio  website', 'completely absent']) {
    const result = buildHighlightedSegments(original, quote)
    assert.equal(result.hasMatch, false)
    assert.equal(result.matchCount, 0)
    assert.deepEqual(result.segments, [{ text: original, highlighted: false }])
  }
})

test('null, undefined, empty quotes, and Missing findings are not clickable and highlight nothing', () => {
  const original = 'Build a modern website.'

  assert.equal(
    isFindingQuoteClickable(
      { classification: 'Confirmed', supporting_quote: 'modern' },
      'Confirmed',
    ),
    true,
  )
  assert.equal(
    isFindingQuoteClickable(
      { classification: 'Unclear', supporting_quote: 'modern' },
      'Unclear',
    ),
    true,
  )
  assert.equal(
    isFindingQuoteClickable(
      { classification: 'Missing', supporting_quote: null },
      'Missing',
    ),
    false,
  )
  assert.equal(
    isFindingQuoteClickable(
      { classification: 'Missing', supporting_quote: 'website' },
      'Missing',
    ),
    false,
  )
  assert.equal(
    isFindingQuoteClickable(
      { classification: 'Confirmed', supporting_quote: null },
      'Confirmed',
    ),
    false,
  )
  assert.equal(
    isFindingQuoteClickable(
      { classification: 'Unclear', supporting_quote: '' },
      'Unclear',
    ),
    false,
  )

  for (const quote of [null, undefined, '']) {
    const result = buildHighlightedSegments(original, quote)
    assert.equal(result.hasMatch, false)
    assert.equal(result.matchCount, 0)
    assert.deepEqual(result.segments, [{ text: original, highlighted: false }])
  }
})

test('switching findings replaces previous highlight and repeat click clears it', () => {
  const first = {
    key: 'Confirmed-0',
    groupClassification: 'Confirmed',
    classification: 'Confirmed',
    requirement: 'Portfolio website',
    quote: 'portfolio website',
  }
  const second = {
    key: 'Unclear-0',
    groupClassification: 'Unclear',
    classification: 'Unclear',
    requirement: 'Modern aesthetic',
    quote: 'modern',
  }
  const missingCandidate = {
    key: 'Missing-0',
    groupClassification: 'Missing',
    classification: 'Missing',
    requirement: 'Budget',
    quote: null,
  }
  const emptyQuoteCandidate = {
    key: 'Confirmed-1',
    groupClassification: 'Confirmed',
    classification: 'Confirmed',
    requirement: 'Empty',
    quote: '',
  }

  let selected = resolveNextSelectedFinding(null, first)
  assert.equal(selected, first)

  // Switching replaces the previous highlight.
  selected = resolveNextSelectedFinding(selected, second)
  assert.equal(selected, second)

  // Non-clickable findings do not alter selection.
  selected = resolveNextSelectedFinding(selected, missingCandidate)
  assert.equal(selected, second)
  selected = resolveNextSelectedFinding(selected, emptyQuoteCandidate)
  assert.equal(selected, second)

  // Clicking the active finding again clears the highlight.
  selected = resolveNextSelectedFinding(selected, second)
  assert.equal(selected, null)
})

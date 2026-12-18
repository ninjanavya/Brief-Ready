/**
 * Return true only when a finding is Confirmed or Unclear and has a non-empty quote.
 */
export function isFindingQuoteClickable(finding, groupClassification) {
  if (
    groupClassification === 'Missing' ||
    finding?.classification === 'Missing'
  ) {
    return false
  }
  return (
    typeof finding?.supporting_quote === 'string' &&
    finding.supporting_quote.length > 0
  )
}

/**
 * Find all exact, case-sensitive substring match intervals [start, end) in text.
 */
export function findExactQuoteRanges(text, quote) {
  if (
    typeof text !== 'string' ||
    typeof quote !== 'string' ||
    quote.length === 0 ||
    text.length === 0
  ) {
    return []
  }

  const ranges = []
  let searchFrom = 0

  while (searchFrom <= text.length - quote.length) {
    const matchIndex = text.indexOf(quote, searchFrom)
    if (matchIndex === -1) {
      break
    }
    ranges.push({ start: matchIndex, end: matchIndex + quote.length })
    searchFrom = matchIndex + 1
  }

  return ranges
}

/**
 * Merge overlapping [start, end) intervals into sorted, disjoint intervals.
 */
export function mergeOverlappingRanges(ranges) {
  if (!Array.isArray(ranges) || ranges.length === 0) {
    return []
  }

  const sorted = [...ranges].sort((a, b) => a.start - b.start || a.end - b.end)
  const merged = [{ start: sorted[0].start, end: sorted[0].end }]

  for (let i = 1; i < sorted.length; i += 1) {
    const current = merged[merged.length - 1]
    const next = sorted[i]
    if (next.start < current.end) {
      current.end = Math.max(current.end, next.end)
    } else {
      merged.push({ start: next.start, end: next.end })
    }
  }

  return merged
}

/**
 * Split text into flat highlighted/unhighlighted segments preserving every character verbatim.
 */
export function buildHighlightedSegments(text, quote) {
  const safeText = typeof text === 'string' ? text : ''
  const rawRanges = findExactQuoteRanges(safeText, quote)

  if (rawRanges.length === 0) {
    return {
      segments: safeText ? [{ text: safeText, highlighted: false }] : [],
      matchCount: 0,
      hasMatch: false,
    }
  }

  const merged = mergeOverlappingRanges(rawRanges)
  const segments = []
  let cursor = 0

  for (const range of merged) {
    if (range.start > cursor) {
      segments.push({
        text: safeText.slice(cursor, range.start),
        highlighted: false,
      })
    }
    segments.push({
      text: safeText.slice(range.start, range.end),
      highlighted: true,
    })
    cursor = range.end
  }

  if (cursor < safeText.length) {
    segments.push({
      text: safeText.slice(cursor),
      highlighted: false,
    })
  }

  return {
    segments,
    matchCount: rawRanges.length,
    hasMatch: true,
  }
}

/**
 * Resolve next selected finding state: toggle off on repeat click, replace on switch, ignore non-clickable.
 */
export function resolveNextSelectedFinding(currentSelection, candidate) {
  if (
    !candidate ||
    !isFindingQuoteClickable(
      {
        classification: candidate.classification,
        supporting_quote: candidate.quote,
      },
      candidate.groupClassification,
    )
  ) {
    return currentSelection ?? null
  }

  if (currentSelection?.key === candidate.key) {
    return null
  }

  return candidate
}

const EXPLICIT_EXCLUSION_PATTERN =
  /\b(?:(?:do\s+not|don't|must\s+not|should\s+not|never)\s+(?:build|create|develop|implement|include|add|support|make|deliver)|(?:explicitly\s+|strictly\s+)?(?:out[- ]of[- ]scope|not\s+in\s+(?:the\s+)?(?:project\s+)?scope|not\s+part\s+of\s+(?:the\s+)?(?:project\s+)?scope)|(?:explicit\s+|negative\s+|scope\s+)?exclusions?(?:\s+of)?|explicitly\s+excluded|excluded\s+from(?:\s+(?:the|this|initial|current|v1|mvp|project))?\s+scope|exclud(?:e|ed|ing)\s+from\s+(?:the\s+|this\s+)?(?:project|initial|current|v1|mvp)?\s*scope|exclud(?:e|ed|ing)\s+(?:(?:a|an|the)\s+)?(?:[a-z0-9-]+\s+){0,2}(?:app|apps|application|applications|client|portal|feature|features|module|modules|integration|integrations|website|site|platform|support)|not\s+to\s+be\s+(?:built|created|developed|included|implemented|supported)|omitted\s+from\s+(?:the\s+|this\s+)?(?:project\s+)?scope|no\s+(?:native\s+|ios\s+|android\s+)?mobile\s+apps?)\b/i

function normalizeText(value) {
  return typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : ''
}

export function isExplicitExclusionFinding(finding) {
  if (!finding || typeof finding !== 'object') {
    return false
  }
  const fields = [
    normalizeText(finding.requirement),
    normalizeText(finding.explanation),
    normalizeText(finding.supporting_quote),
  ]
  return fields.some((field) => field.length > 0 && EXPLICIT_EXCLUSION_PATTERN.test(field))
}

function formatFindingsList(findings, formatter, emptyMessage) {
  if (!findings || findings.length === 0) {
    return emptyMessage
  }
  return findings.map(formatter).join('\n')
}

function hasValidQuote(item) {
  return (
    typeof item?.supporting_quote === 'string' &&
    item.supporting_quote.trim().length > 0
  )
}

export function buildFinalBrief({ analysis, clarifications, deliverables }) {
  if (!analysis) {
    return ''
  }

  const confirmed = analysis.findings.filter(
    (item) => item.classification === 'Confirmed',
  )
  const unclear = analysis.findings.filter(
    (item) => item.classification === 'Unclear',
  )
  const missing = analysis.findings.filter(
    (item) => item.classification === 'Missing',
  )
  const unverifiedCount = analysis.findings.filter(
    (item) => item.evidence_status === 'unverified',
  ).length

  const hasUnresolved =
    unclear.length > 0 ||
    missing.length > 0 ||
    unverifiedCount > 0 ||
    Boolean(
      deliverables?.deliverables?.some(
        (item) => item.requires_confirmation || item.status === 'Requires Confirmation',
      ),
    )

  const unclearSummary =
    unverifiedCount > 0
      ? `${unclear.length} unclear (unresolved; ${unverifiedCount} unverified requiring manual review)`
      : `${unclear.length} unclear (unresolved)`

  const overviewSection = [
    '## Project Overview',
    `Original Request: ${analysis.project_request}`,
    `Summary: ${confirmed.length} confirmed, ${unclearSummary}, ${missing.length} missing (unresolved).`,
    hasUnresolved
      ? 'Scope Status: [UNRESOLVED ITEMS PRESENT] Confirm unclear and missing details with the client before finalizing scope.'
      : 'Scope Status: All extracted requirements are confirmed.',
  ].join('\n')

  const confirmedSection = [
    '## Confirmed Requirements',
    formatFindingsList(
      confirmed,
      (item) => {
        const quoteSuffix = hasValidQuote(item)
          ? ` (Quote: "${item.supporting_quote}")`
          : ''
        return `- ${item.requirement}: ${item.explanation}${quoteSuffix}`
      },
      '- None identified.',
    ),
  ].join('\n')

  const unclearSection = [
    '## Unclear Requirements (Unresolved)',
    formatFindingsList(
      unclear,
      (item) => {
        const isUnverified = item.evidence_status === 'unverified'
        const isExcluded = isExplicitExclusionFinding(item)
        const prefix = isUnverified
          ? '[UNRESOLVED - UNVERIFIED - MANUAL REVIEW REQUIRED]'
          : isExcluded
            ? '[EXCLUDED - OUT OF SCOPE]'
            : '[UNRESOLVED - NEEDS CLARIFICATION]'
        const quoteSuffix = hasValidQuote(item)
          ? ` (Quote: "${item.supporting_quote}")`
          : isUnverified
            ? ' (No verified supporting quote)'
            : ' (No supporting quote)'
        return `- ${prefix} ${item.requirement}: ${item.explanation}${quoteSuffix}`
      },
      '- None identified.',
    ),
  ].join('\n')

  const missingSection = [
    '## Missing Information (Unresolved - Not Provided)',
    formatFindingsList(
      missing,
      (item) =>
        `- [UNRESOLVED - NOT PROVIDED] ${item.requirement}: ${item.explanation}`,
      '- None identified.',
    ),
  ].join('\n')

  let clarificationsBody = ''
  if (clarifications) {
    if (clarifications.questions.length === 0) {
      clarificationsBody = '- No clarification questions needed.'
    } else {
      clarificationsBody = clarifications.questions
        .map(
          (item, index) =>
            `${index + 1}. [UNRESOLVED | ${item.classification} - ${item.target_requirement} | Priority: ${item.priority}] ${item.question}\n   Reason: ${item.reason}`,
        )
        .join('\n')
    }
  } else if (unclear.length > 0 || missing.length > 0) {
    clarificationsBody =
      '- [UNRESOLVED - PENDING] Clarification questions have not been generated yet.'
  } else {
    clarificationsBody =
      '- No clarification questions needed (no unclear or missing items).'
  }

  const clarificationsSection = [
    '## Clarification Questions',
    clarificationsBody,
  ].join('\n')

  let deliverablesBody = ''
  if (deliverables) {
    if (deliverables.deliverables.length === 0) {
      deliverablesBody = '- No deliverables generated.'
    } else {
      deliverablesBody = deliverables.deliverables
        .map((item) => {
          const isUnresolved =
            item.requires_confirmation || item.status === 'Requires Confirmation'
          const label = isUnresolved
            ? 'UNRESOLVED - REQUIRES CONFIRMATION'
            : 'CONFIRMED'
          return `- [${label}] ${item.title}: ${item.description} (Based on: ${item.based_on})`
        })
        .join('\n')
    }
  } else {
    deliverablesBody =
      '- [PENDING] Deliverables checklist has not been generated yet.'
  }

  const deliverablesSection = [
    '## Deliverables',
    deliverablesBody,
  ].join('\n')

  return [
    overviewSection,
    confirmedSection,
    unclearSection,
    missingSection,
    clarificationsSection,
    deliverablesSection,
  ].join('\n\n')
}

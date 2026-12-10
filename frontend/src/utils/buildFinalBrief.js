function formatFindingsList(findings, formatter, emptyMessage) {
  if (!findings || findings.length === 0) {
    return emptyMessage
  }
  return findings.map(formatter).join('\n')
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

  const hasUnresolved =
    unclear.length > 0 ||
    missing.length > 0 ||
    Boolean(
      deliverables?.deliverables?.some(
        (item) => item.requires_confirmation || item.status === 'Requires Confirmation',
      ),
    )

  const overviewSection = [
    '## Project Overview',
    `Original Request: ${analysis.project_request}`,
    `Summary: ${confirmed.length} confirmed, ${unclear.length} unclear (unresolved), ${missing.length} missing (unresolved).`,
    hasUnresolved
      ? 'Scope Status: [UNRESOLVED ITEMS PRESENT] Confirm unclear and missing details with the client before finalizing scope.'
      : 'Scope Status: All extracted requirements are confirmed.',
  ].join('\n')

  const confirmedSection = [
    '## Confirmed Requirements',
    formatFindingsList(
      confirmed,
      (item) =>
        `- ${item.requirement}: ${item.explanation} (Quote: "${item.supporting_quote}")`,
      '- None identified.',
    ),
  ].join('\n')

  const unclearSection = [
    '## Unclear Requirements (Unresolved)',
    formatFindingsList(
      unclear,
      (item) =>
        `- [UNRESOLVED - NEEDS CLARIFICATION] ${item.requirement}: ${item.explanation} (Quote: "${item.supporting_quote}")`,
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

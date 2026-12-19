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

const WINDOWS_RESERVED_BASENAMES = new Set([
  'con',
  'prn',
  'aux',
  'nul',
  'com1',
  'com2',
  'com3',
  'com4',
  'com5',
  'com6',
  'com7',
  'com8',
  'com9',
  'lpt1',
  'lpt2',
  'lpt3',
  'lpt4',
  'lpt5',
  'lpt6',
  'lpt7',
  'lpt8',
  'lpt9',
])

const DEFAULT_BRIEF_BASENAME = 'project-brief'
const MAX_FILENAME_BASENAME_LENGTH = 60

export function sanitizeMarkdownFilename(title, fallbackBasename = DEFAULT_BRIEF_BASENAME) {
  const safeFallback =
    typeof fallbackBasename === 'string' && /^[a-z0-9-]+$/i.test(fallbackBasename)
      ? fallbackBasename.toLowerCase()
      : DEFAULT_BRIEF_BASENAME

  const raw = typeof title === 'string' ? title : ''
  const withoutExtension = raw.replace(/\.md$/i, '')
  const normalizedSlug = withoutExtension
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, MAX_FILENAME_BASENAME_LENGTH)
    .replace(/-+$/g, '')

  const basename =
    !normalizedSlug || WINDOWS_RESERVED_BASENAMES.has(normalizedSlug)
      ? safeFallback
      : normalizedSlug

  return `${basename}.md`
}

export function deriveBriefTitle({ analysis, briefText } = {}) {
  if (typeof briefText === 'string') {
    const h1Match = briefText.match(/^\s*#\s+([^\r\n]+)$/m)
    if (h1Match?.[1]?.trim()) {
      return h1Match[1].trim()
    }
  }

  const findings = Array.isArray(analysis?.findings) ? analysis.findings : []
  const confirmed = findings.find(
    (item) =>
      item?.classification === 'Confirmed' &&
      typeof item?.requirement === 'string' &&
      item.requirement.trim().length > 0,
  )
  if (confirmed) {
    return confirmed.requirement.trim()
  }

  const nonExcludedUnclear = findings.find(
    (item) =>
      item?.classification === 'Unclear' &&
      !isExplicitExclusionFinding(item) &&
      typeof item?.requirement === 'string' &&
      item.requirement.trim().length > 0,
  )
  if (nonExcludedUnclear) {
    return nonExcludedUnclear.requirement.trim()
  }

  return DEFAULT_BRIEF_BASENAME
}

export function downloadBriefAsMarkdown({
  briefText,
  analysis = null,
  filename = null,
  BlobImpl = globalThis.Blob,
  urlApi = globalThis.URL,
  doc = globalThis.document,
  scheduleRevoke = (fn) => setTimeout(fn, 1000),
} = {}) {
  if (typeof briefText !== 'string' || !briefText.trim()) {
    return {
      ok: false,
      filename: null,
      message: 'Final brief is empty.',
    }
  }

  if (
    typeof BlobImpl !== 'function' ||
    typeof urlApi?.createObjectURL !== 'function' ||
    typeof doc?.createElement !== 'function' ||
    !doc?.body
  ) {
    return {
      ok: false,
      filename: null,
      message: 'Markdown download is not available in this browser context.',
    }
  }

  const resolvedFilename =
    typeof filename === 'string' && filename.trim()
      ? sanitizeMarkdownFilename(filename)
      : sanitizeMarkdownFilename(deriveBriefTitle({ analysis, briefText }))

  const blob = new BlobImpl([briefText], {
    type: 'text/markdown;charset=utf-8',
  })
  const objectUrl = urlApi.createObjectURL(blob)
  let anchor = null
  let cleanupScheduled = false

  try {
    anchor = doc.createElement('a')
    anchor.href = objectUrl
    anchor.download = resolvedFilename
    if (anchor.style) {
      anchor.style.display = 'none'
    }
    doc.body.appendChild(anchor)
    anchor.click()

    if (typeof urlApi.revokeObjectURL === 'function') {
      scheduleRevoke(() => {
        urlApi.revokeObjectURL(objectUrl)
      })
      cleanupScheduled = true
    }

    return {
      ok: true,
      filename: resolvedFilename,
      message: `Downloaded ${resolvedFilename}.`,
    }
  } catch (err) {
    return {
      ok: false,
      filename: resolvedFilename,
      message: err?.message || 'Could not initiate Markdown download.',
    }
  } finally {
    if (anchor && typeof anchor.remove === 'function') {
      anchor.remove()
    } else if (anchor && typeof doc.body.removeChild === 'function') {
      try {
        doc.body.removeChild(anchor)
      } catch {
        // Ignore if already detached.
      }
    }
    if (!cleanupScheduled && typeof urlApi.revokeObjectURL === 'function') {
      urlApi.revokeObjectURL(objectUrl)
    }
  }
}

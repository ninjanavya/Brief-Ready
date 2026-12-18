import assert from 'node:assert/strict'
import test from 'node:test'

import { buildFinalBrief, isExplicitExclusionFinding } from './buildFinalBrief.js'

test('buildFinalBrief never prints literal "null" quotes and labels unverified findings for manual review', () => {
  const brief = buildFinalBrief({
    analysis: {
      project_request: 'Build a portfolio website.',
      findings: [
        {
          requirement: 'Portfolio website',
          classification: 'Confirmed',
          supporting_quote: 'portfolio website',
          explanation: 'Explicitly requested.',
          evidence_status: 'verified',
        },
        {
          requirement: 'Modern styling',
          classification: 'Unclear',
          supporting_quote: null,
          explanation: 'Could not verify exact quote; manual verification is required.',
          evidence_status: 'unverified',
        },
        {
          requirement: 'Project timeline',
          classification: 'Missing',
          supporting_quote: null,
          explanation: 'No timeline provided.',
          evidence_status: 'verified',
        },
      ],
    },
    clarifications: null,
    deliverables: null,
  })

  assert.equal(brief.includes('(Quote: "null")'), false)
  assert.equal(brief.includes('"null"'), false)
  assert.match(brief, /UNVERIFIED - MANUAL REVIEW REQUIRED/)
  assert.match(brief, /No verified supporting quote/)
  assert.match(brief, /1 unverified requiring manual review/)
  assert.match(brief, /\(Quote: "portfolio website"\)/)
})

test('buildFinalBrief preserves ordinary Unclear quote formatting when quote is present', () => {
  const brief = buildFinalBrief({
    analysis: {
      project_request: 'Build a modern portfolio website.',
      findings: [
        {
          requirement: 'Modern aesthetic',
          classification: 'Unclear',
          supporting_quote: 'modern',
          explanation: 'Subjective styling term.',
          evidence_status: 'verified',
        },
      ],
    },
    clarifications: null,
    deliverables: null,
  })

  assert.match(
    brief,
    /- \[UNRESOLVED - NEEDS CLARIFICATION\] Modern aesthetic: Subjective styling term\. \(Quote: "modern"\)/,
  )
  assert.equal(brief.includes('MANUAL REVIEW REQUIRED'), false)
})

test('isExplicitExclusionFinding detects mobile-app exclusions across requirement, explanation, and supporting_quote', () => {
  assert.equal(
    isExplicitExclusionFinding({
      requirement: 'Do not build a mobile app',
      explanation: 'Extracted finding.',
      supporting_quote: 'mobile app',
    }),
    true,
  )
  assert.equal(
    isExplicitExclusionFinding({
      requirement: 'Mobile app',
      explanation: 'Marked Unclear because it states an explicit scope exclusion rather than a confirmed deliverable.',
      supporting_quote: 'mobile app',
    }),
    true,
  )
  assert.equal(
    isExplicitExclusionFinding({
      requirement: 'Mobile application',
      explanation: 'Mentioned in request.',
      supporting_quote: 'do not build a mobile app',
    }),
    true,
  )
  assert.equal(
    isExplicitExclusionFinding({
      requirement: 'Modern aesthetic',
      explanation: 'Subjective design preference that needs clarification.',
      supporting_quote: 'modern',
    }),
    false,
  )
  assert.equal(isExplicitExclusionFinding(null), false)
})

test('buildFinalBrief labels explicit mobile-app exclusions as [EXCLUDED - OUT OF SCOPE] while keeping ordinary Unclear findings unchanged', () => {
  const brief = buildFinalBrief({
    analysis: {
      project_request:
        'Build a modern website. Explicitly out of scope: do not build a mobile app.',
      findings: [
        {
          requirement: 'Build a website',
          classification: 'Confirmed',
          supporting_quote: 'website',
          explanation: 'Client requested building a website.',
          evidence_status: 'verified',
        },
        {
          requirement: 'Modern aesthetic',
          classification: 'Unclear',
          supporting_quote: 'modern',
          explanation: 'Subjective styling term that needs clarification.',
          evidence_status: 'verified',
        },
        {
          requirement: 'Do not build a mobile app',
          classification: 'Unclear',
          supporting_quote: 'do not build a mobile app',
          explanation:
            'Marked Unclear because it states an explicit scope exclusion rather than a confirmed current-scope deliverable.',
          evidence_status: 'verified',
        },
      ],
    },
    clarifications: null,
    deliverables: null,
  })

  assert.match(
    brief,
    /- \[UNRESOLVED - NEEDS CLARIFICATION\] Modern aesthetic: Subjective styling term that needs clarification\. \(Quote: "modern"\)/,
  )
  assert.match(
    brief,
    /- \[EXCLUDED - OUT OF SCOPE\] Do not build a mobile app: Marked Unclear because it states an explicit scope exclusion rather than a confirmed current-scope deliverable\. \(Quote: "do not build a mobile app"\)/,
  )
  assert.equal(
    brief.includes('[UNRESOLVED - NEEDS CLARIFICATION] Do not build a mobile app'),
    false,
  )
})

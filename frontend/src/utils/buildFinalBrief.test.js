import assert from 'node:assert/strict'
import test from 'node:test'

import {
  buildFinalBrief,
  deriveBriefTitle,
  downloadBriefAsMarkdown,
  isExplicitExclusionFinding,
  sanitizeMarkdownFilename,
} from './buildFinalBrief.js'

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

test('sanitizeMarkdownFilename produces safe slugs and falls back cleanly', () => {
  assert.equal(
    sanitizeMarkdownFilename('Café & Bakery / Store: Phase <1>? *v2*'),
    'cafe-bakery-store-phase-1-v2.md',
  )
  assert.equal(sanitizeMarkdownFilename('Portfolio Website.md'), 'portfolio-website.md')
  assert.equal(sanitizeMarkdownFilename('   '), 'project-brief.md')
  assert.equal(sanitizeMarkdownFilename('///:::**?'), 'project-brief.md')
  assert.equal(sanitizeMarkdownFilename('CON'), 'project-brief.md')
  assert.equal(sanitizeMarkdownFilename('../../../etc/passwd'), 'etc-passwd.md')
})

test('deriveBriefTitle uses custom H1 first, else Confirmed requirement, skipping exclusions', () => {
  assert.equal(
    deriveBriefTitle({
      briefText: '# Custom Café Launch\n\n## Project Overview\nDetails',
      analysis: {
        findings: [{ requirement: 'Bakery site', classification: 'Confirmed' }],
      },
    }),
    'Custom Café Launch',
  )
  assert.equal(
    deriveBriefTitle({
      briefText: '## Project Overview\nSummary',
      analysis: {
        findings: [
          {
            requirement: 'Do not build a mobile app',
            classification: 'Unclear',
            explanation: 'Explicit scope exclusion.',
            supporting_quote: 'do not build a mobile app',
          },
          { requirement: 'Clinic booking portal', classification: 'Confirmed' },
        ],
      },
    }),
    'Clinic booking portal',
  )
  assert.equal(
    deriveBriefTitle({
      briefText: '## Project Overview\nSummary',
      analysis: {
        findings: [
          {
            requirement: 'Mobile app',
            classification: 'Unclear',
            explanation: 'Explicitly out of scope.',
            supporting_quote: 'do not build a mobile app',
          },
        ],
      },
    }),
    'project-brief',
  )
})

test('downloadBriefAsMarkdown exports exact visible brief content preserving headings, lists, labels, exclusions, and special characters', async () => {
  const analysis = {
    project_request: 'Build a café & <shop> portal ($5,000) — do not build a mobile app.',
    findings: [
      {
        requirement: 'Café & <Shop> Portal',
        classification: 'Confirmed',
        supporting_quote: 'café & <shop> portal',
        explanation: 'Requested web portal with $5,000 budget.',
        evidence_status: 'verified',
      },
      {
        requirement: 'Do not build a mobile app',
        classification: 'Unclear',
        supporting_quote: 'do not build a mobile app',
        explanation: 'Explicit scope exclusion.',
        evidence_status: 'verified',
      },
      {
        requirement: 'Hosting environment',
        classification: 'Missing',
        supporting_quote: null,
        explanation: 'No hosting target specified.',
        evidence_status: 'verified',
      },
    ],
  }
  const visibleBrief = buildFinalBrief({
    analysis,
    clarifications: {
      questions: [
        {
          question: 'Which hosting provider do you prefer?',
          target_requirement: 'Hosting environment',
          classification: 'Missing',
          priority: 'High',
          reason: 'Needed for deployment planning.',
        },
      ],
    },
    deliverables: {
      deliverables: [
        {
          title: 'Web Portal',
          description: 'Core portal build.',
          status: 'Confirmed',
          requires_confirmation: false,
          based_on: 'Café & <Shop> Portal',
        },
      ],
    },
  })

  const createdBlobs = []
  class FakeBlob {
    constructor(parts, options) {
      this.parts = parts
      this.options = options
      createdBlobs.push(this)
    }
    async text() {
      return this.parts.join('')
    }
  }

  const revokedUrls = []
  const scheduledCallbacks = []
  const appendedAnchors = []
  let removed = false
  let clicked = false

  const fakeAnchor = {
    href: '',
    download: '',
    style: {},
    click() {
      clicked = true
    },
    remove() {
      removed = true
    },
  }
  const fakeDoc = {
    body: {
      appendChild(el) {
        appendedAnchors.push(el)
      },
    },
    createElement(tag) {
      assert.equal(tag, 'a')
      return fakeAnchor
    },
  }
  const fakeUrlApi = {
    createObjectURL() {
      return 'blob:briefready-test-1'
    },
    revokeObjectURL(url) {
      revokedUrls.push(url)
    },
  }

  const result = downloadBriefAsMarkdown({
    briefText: visibleBrief,
    analysis,
    BlobImpl: FakeBlob,
    urlApi: fakeUrlApi,
    doc: fakeDoc,
    scheduleRevoke: (fn) => scheduledCallbacks.push(fn),
  })

  assert.equal(result.ok, true)
  assert.equal(result.filename, 'cafe-shop-portal.md')
  assert.equal(clicked, true)
  assert.equal(removed, true)
  assert.equal(appendedAnchors.length, 1)
  assert.equal(fakeAnchor.href, 'blob:briefready-test-1')
  assert.equal(fakeAnchor.download, 'cafe-shop-portal.md')
  assert.equal(createdBlobs.length, 1)
  assert.equal(createdBlobs[0].options.type, 'text/markdown;charset=utf-8')
  assert.equal(await createdBlobs[0].text(), visibleBrief)

  assert.equal(revokedUrls.length, 0)
  assert.equal(scheduledCallbacks.length, 1)
  scheduledCallbacks[0]()
  assert.deepEqual(revokedUrls, ['blob:briefready-test-1'])
})

test('downloadBriefAsMarkdown revokes object URL immediately if click throws and handles empty brief safely', () => {
  const revokedUrls = []
  const fakeDoc = {
    body: { appendChild() {}, removeChild() {} },
    createElement() {
      return {
        style: {},
        click() {
          throw new Error('Click blocked')
        },
      }
    },
  }
  const fakeUrlApi = {
    createObjectURL: () => 'blob:err-1',
    revokeObjectURL: (url) => revokedUrls.push(url),
  }
  class FakeBlob {}

  const failResult = downloadBriefAsMarkdown({
    briefText: '## Project Overview\nContent',
    BlobImpl: FakeBlob,
    urlApi: fakeUrlApi,
    doc: fakeDoc,
  })
  assert.equal(failResult.ok, false)
  assert.match(failResult.message, /Click blocked/)
  assert.deepEqual(revokedUrls, ['blob:err-1'])

  const emptyResult = downloadBriefAsMarkdown({ briefText: '   ' })
  assert.equal(emptyResult.ok, false)
  assert.match(emptyResult.message, /empty/i)
})

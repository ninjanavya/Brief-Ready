import assert from 'node:assert/strict'
import test from 'node:test'

import {
  API_REQUEST_TIMEOUT_MS,
  formatErrorMessage,
  postJsonWithHealthRecovery,
  probeBackendHealthOnce,
} from './apiClient.js'

test('API_REQUEST_TIMEOUT_MS stays below Cloudflare/Render 100s proxy cutoff', () => {
  assert.equal(API_REQUEST_TIMEOUT_MS, 85000)
  assert.ok(API_REQUEST_TIMEOUT_MS < 100000)
})

test('successful POST marks backend connected without sending extra health checks', async () => {
  const calls = []
  const statuses = []

  const data = await postJsonWithHealthRecovery({
    baseUrl: 'https://api.example.com/',
    path: '/api/analyze',
    payload: { project_request: 'Build a website.' },
    onStatusChange: (status) => statuses.push(status),
    fetchImpl: async (url) => {
      calls.push(url)
      return {
        ok: true,
        status: 200,
        json: async () => ({ project_request: 'Build a website.', findings: [] }),
      }
    },
  })

  assert.equal(calls.length, 1)
  assert.equal(calls[0], 'https://api.example.com/api/analyze')
  assert.deepEqual(statuses, ['connected'])
  assert.deepEqual(data.findings, [])
})

test('HTTP error response from server keeps backend connected and surfaces detail', async () => {
  const calls = []
  const statuses = []

  await assert.rejects(
    () =>
      postJsonWithHealthRecovery({
        baseUrl: 'https://api.example.com',
        path: '/api/analyze',
        payload: { project_request: 'Build a website.' },
        onStatusChange: (status) => statuses.push(status),
        fetchImpl: async (url) => {
          calls.push(url)
          return {
            ok: false,
            status: 503,
            json: async () => ({
              detail: 'The AI service is temporarily unavailable due to high demand.',
            }),
          }
        },
      }),
    /temporarily unavailable due to high demand/,
  )

  assert.equal(calls.length, 1)
  assert.deepEqual(statuses, ['connected'])
})

test('client timeout shows actionable wait duration without triggering extra health probe', async () => {
  const calls = []
  const statuses = []

  await assert.rejects(
    () =>
      postJsonWithHealthRecovery({
        baseUrl: 'https://api.example.com',
        path: '/api/analyze',
        payload: { project_request: 'Build a website.' },
        timeoutMs: 85000,
        onStatusChange: (status) => statuses.push(status),
        fetchImpl: async (url) => {
          calls.push(url)
          const err = new Error('The operation was aborted')
          err.name = 'AbortError'
          throw err
        },
      }),
    /timed out after 85 seconds.*please try again/i,
  )

  assert.equal(calls.length, 1)
  assert.deepEqual(statuses, [])
})

test('network/proxy drop probes /api/health once: marks disconnected when health fails', async () => {
  const calls = []
  const statuses = []

  await assert.rejects(
    () =>
      postJsonWithHealthRecovery({
        baseUrl: 'https://api.example.com',
        path: '/api/analyze',
        payload: { project_request: 'Build a website.' },
        isOnline: () => true,
        onStatusChange: (status) => statuses.push(status),
        fetchImpl: async (url) => {
          calls.push(url)
          throw new TypeError('Failed to fetch')
        },
      }),
    /could not reach the backend service right now/i,
  )

  assert.deepEqual(calls, [
    'https://api.example.com/api/analyze',
    'https://api.example.com/api/health',
  ])
  assert.deepEqual(statuses, ['disconnected'])
})

test('network/proxy drop probes /api/health once: keeps connected and gives retry guidance when backend recovers', async () => {
  const calls = []
  const statuses = []

  await assert.rejects(
    () =>
      postJsonWithHealthRecovery({
        baseUrl: 'https://api.example.com',
        path: '/api/analyze',
        payload: { project_request: 'Build a website.' },
        isOnline: () => true,
        onStatusChange: (status) => statuses.push(status),
        fetchImpl: async (url) => {
          calls.push(url)
          if (url.endsWith('/api/analyze')) {
            throw new TypeError('Failed to fetch')
          }
          return {
            ok: true,
            status: 200,
            json: async () => ({ status: 'ok' }),
          }
        },
      }),
    /interrupted before finishing.*backend is reachable now/i,
  )

  assert.deepEqual(calls, [
    'https://api.example.com/api/analyze',
    'https://api.example.com/api/health',
  ])
  assert.deepEqual(statuses, ['connected'])
})

test('browser offline skips unnecessary /api/health probe and marks disconnected', async () => {
  const calls = []
  const statuses = []

  await assert.rejects(
    () =>
      postJsonWithHealthRecovery({
        baseUrl: 'https://api.example.com',
        path: '/api/analyze',
        payload: { project_request: 'Build a website.' },
        isOnline: () => false,
        onStatusChange: (status) => statuses.push(status),
        fetchImpl: async (url) => {
          calls.push(url)
          throw new TypeError('Failed to fetch')
        },
      }),
    /appear to be offline/i,
  )

  assert.deepEqual(calls, ['https://api.example.com/api/analyze'])
  assert.deepEqual(statuses, ['disconnected'])
})

test('probeBackendHealthOnce reports parent abort cleanly without masking disconnects', async () => {
  const controller = new AbortController()
  controller.abort()

  const abortedResult = await probeBackendHealthOnce({
    baseUrl: 'https://api.example.com',
    signal: controller.signal,
    fetchImpl: async () => {
      throw new Error('Should not run')
    },
  })
  assert.deepEqual(abortedResult, { ok: false, aborted: true, timedOut: false })
  assert.equal(
    formatErrorMessage(null, 504),
    'The request timed out on the server. Please try again.',
  )
  assert.equal(
    formatErrorMessage(null, 503),
    'The AI service is temporarily unavailable due to high demand. Please wait a few seconds and try again.',
  )
  assert.equal(
    formatErrorMessage(null, 502),
    'The AI service could not complete the request cleanly. Please try again shortly.',
  )
})

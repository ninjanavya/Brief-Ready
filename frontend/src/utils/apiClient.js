export const HEALTH_CHECK_TIMEOUT_MS = 15000
export const HEALTH_CHECK_MAX_ATTEMPTS = 4
export const HEALTH_CHECK_RETRY_DELAYS_MS = [1500, 3000, 5000]
export const FAILURE_HEALTH_PROBE_TIMEOUT_MS = 10000
export const API_REQUEST_TIMEOUT_MS = 85000

export function normalizeApiBaseUrl(rawBaseUrl) {
  return (rawBaseUrl ?? '').trim().replace(/\/+$/, '')
}

export function buildApiUrl(baseUrl, path) {
  return `${normalizeApiBaseUrl(baseUrl)}${path}`
}

export function formatErrorMessage(data, status) {
  if (typeof data?.detail === 'string' && data.detail.trim()) {
    return data.detail
  }
  if (Array.isArray(data?.detail) && data.detail.length > 0) {
    return data.detail.map((item) => item.msg || JSON.stringify(item)).join('; ')
  }
  if (status === 504) {
    return 'The request timed out on the server. Please try again.'
  }
  if (status === 503) {
    return 'The AI service is temporarily unavailable due to high demand. Please wait a few seconds and try again.'
  }
  if (status === 502) {
    return 'The AI service could not complete the request cleanly. Please try again shortly.'
  }
  return `Request failed with HTTP ${status}.`
}

export async function probeBackendHealthOnce({
  baseUrl = '',
  fetchImpl = globalThis.fetch,
  timeoutMs = HEALTH_CHECK_TIMEOUT_MS,
  signal,
} = {}) {
  const controller = new AbortController()
  let timedOut = false

  const handleParentAbort = () => {
    controller.abort()
  }
  if (signal) {
    if (signal.aborted) {
      return { ok: false, aborted: true, timedOut: false }
    }
    signal.addEventListener('abort', handleParentAbort, { once: true })
  }

  const timeoutId = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, timeoutMs)

  try {
    const response = await fetchImpl(buildApiUrl(baseUrl, '/api/health'), {
      signal: controller.signal,
    })
    if (!response.ok) {
      return { ok: false, aborted: false, timedOut: false }
    }
    const data = await response.json()
    return {
      ok: data?.status === 'ok',
      aborted: false,
      timedOut: false,
    }
  } catch (err) {
    if (err?.name === 'AbortError' && !timedOut) {
      return { ok: false, aborted: true, timedOut: false }
    }
    return { ok: false, aborted: false, timedOut }
  } finally {
    clearTimeout(timeoutId)
    if (signal) {
      signal.removeEventListener('abort', handleParentAbort)
    }
  }
}

export async function postJsonWithHealthRecovery({
  baseUrl = '',
  path,
  payload,
  fetchImpl = globalThis.fetch,
  timeoutMs = API_REQUEST_TIMEOUT_MS,
  healthProbeTimeoutMs = FAILURE_HEALTH_PROBE_TIMEOUT_MS,
  onStatusChange,
  isOnline = () =>
    typeof navigator === 'undefined' ? true : navigator.onLine !== false,
} = {}) {
  const controller = new AbortController()
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs)

  let response
  try {
    response = await fetchImpl(buildApiUrl(baseUrl, path), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    })
  } catch (err) {
    if (err?.name === 'AbortError') {
      const timeoutSeconds = Math.max(1, Math.round(timeoutMs / 1000))
      throw new Error(
        `The request timed out after ${timeoutSeconds} seconds (the server may be busy or waking up). Please try again.`,
      )
    }

    if (!isOnline()) {
      onStatusChange?.('disconnected')
      throw new Error(
        'You appear to be offline. Please check your internet connection and try again.',
      )
    }

    const healthResult = await probeBackendHealthOnce({
      baseUrl,
      fetchImpl,
      timeoutMs: healthProbeTimeoutMs,
    })

    if (healthResult.ok) {
      onStatusChange?.('connected')
      throw new Error(
        'The request was interrupted before finishing (the server may have been waking up or busy). The backend is reachable now—please try again.',
      )
    }

    onStatusChange?.('disconnected')
    throw new Error(
      'Could not reach the backend service right now (it may be waking up or temporarily unavailable). Please wait a moment and try again.',
    )
  } finally {
    clearTimeout(timeoutId)
  }

  onStatusChange?.('connected')

  let data = null
  try {
    data = await response.json()
  } catch {
    data = null
  }

  if (!response.ok) {
    throw new Error(formatErrorMessage(data, response.status))
  }

  return data
}

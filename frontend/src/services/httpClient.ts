import type { ErrorCode, ErrorResponse } from './types'

export class ApiClientError extends Error {
  readonly status: number
  readonly code: ErrorCode
  readonly details: Record<string, unknown>
  readonly requestId: string

  constructor(
    status: number,
    code: ErrorCode,
    message: string,
    details: Record<string, unknown> = {},
    requestId = '',
  ) {
    super(message)
    this.name = 'ApiClientError'
    this.status = status
    this.code = code
    this.details = details
    this.requestId = requestId
  }
}

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE'
  query?: Record<string, string | number | boolean | undefined>
  body?: unknown
  rawBody?: Blob
  headers?: Record<string, string>
  signal?: AbortSignal
  fetchImpl?: typeof fetch
  baseUrl?: string
}

function getDefaultBaseUrl(): string {
  const envBase =
    typeof import.meta !== 'undefined' && import.meta.env
      ? (import.meta.env.VITE_API_BASE_URL as string | undefined)
      : ''
  return (envBase ?? '').replace(/\/+$/, '')
}

export function buildApiUrl(
  path: string,
  query?: Record<string, string | number | boolean | undefined>,
  baseUrl?: string,
): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`
  const prefix = (baseUrl ?? getDefaultBaseUrl()).replace(/\/+$/, '')
  const searchParams = new URLSearchParams()

  if (query) {
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined) {
        searchParams.set(key, String(value))
      }
    }
  }

  const qs = searchParams.toString()
  return `${prefix}${normalizedPath}${qs ? `?${qs}` : ''}`
}

function isErrorResponse(value: unknown): value is ErrorResponse {
  if (typeof value !== 'object' || value === null || !('error' in value)) {
    return false
  }
  const err = (value as { error: unknown }).error
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    'message' in err &&
    'request_id' in err
  )
}

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const {
    method = 'GET',
    query,
    body,
    rawBody,
    headers: extraHeaders,
    signal,
    fetchImpl = fetch,
    baseUrl,
  } = options
  const url = buildApiUrl(path, query, baseUrl)

  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...extraHeaders,
  }
  if (rawBody !== undefined) {
    headers['Content-Type'] = headers['Content-Type'] ?? (rawBody.type || 'application/octet-stream')
  } else if (body !== undefined) {
    headers['Content-Type'] = 'application/json'
  }

  const requestBody =
    rawBody !== undefined ? rawBody : body !== undefined ? JSON.stringify(body) : undefined

  const response = await fetchImpl(url, {
    method,
    headers,
    body: requestBody,
    signal,
  })

  const rawText = await response.text()
  let parsed: unknown = null
  if (rawText) {
    try {
      parsed = JSON.parse(rawText) as unknown
    } catch {
      parsed = null
    }
  }

  if (!response.ok) {
    if (isErrorResponse(parsed)) {
      throw new ApiClientError(
        response.status,
        parsed.error.code,
        parsed.error.message,
        parsed.error.details ?? {},
        parsed.error.request_id,
      )
    }
    throw new ApiClientError(
      response.status,
      'INTERNAL_SERVER_ERROR',
      `HTTP ${response.status}: 请求失败`,
    )
  }

  return parsed as T
}

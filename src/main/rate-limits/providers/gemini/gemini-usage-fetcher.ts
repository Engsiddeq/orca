import * as z from 'zod'
import { getMainHttpClient } from '../../../network/http-client'
import { lazyZodSchema } from '../../../../shared/schema/lazy-zod-schema'
import type {
  ProviderRateLimits,
  UsageRateLimitFailureKind
} from '../../../../shared/agent-usage/rate-limits/rate-limit-types'
import {
  loadProjectId,
  readAuthJson,
  readGeminiCredentials,
  saveGeminiCredentials,
  requestSignal,
  tryRefreshTokenFromBundle,
  type GeminiCredentials,
  type GeminiCredentialsSnapshot,
  type GoogleAuthEntry
} from './gemini-oauth-sources'
import {
  buildRateLimitBucket,
  deduplicateBuckets,
  deriveSessionSummary
} from './gemini-bucket-formatting'
import { classifyThrownUsageRequestError } from '../usage-request-failure-kind'

const RETRIEVE_QUOTA_URL = 'https://cloudcode-pa.googleapis.com/v1internal:retrieveUserQuota'

const QuotaBucketSchema = lazyZodSchema(() =>
  z.object({ remainingFraction: z.number().finite(), resetTime: z.string(), modelId: z.string() })
)
type QuotaBucket = z.infer<typeof QuotaBucketSchema>

function parseQuotaResponse(data: unknown): QuotaBucket[] {
  let rawBuckets: unknown[] = []
  if (Array.isArray(data)) {
    rawBuckets = data
  } else if (data && typeof data === 'object' && 'buckets' in data && Array.isArray(data.buckets)) {
    rawBuckets = data.buckets
  }
  return rawBuckets.flatMap((bucket) => {
    const parsed = QuotaBucketSchema.safeParse(bucket)
    return parsed.success ? [parsed.data] : []
  })
}

function geminiError(err: unknown, failureKind?: UsageRateLimitFailureKind): ProviderRateLimits {
  return {
    provider: 'gemini',
    session: null,
    weekly: null,
    updatedAt: Date.now(),
    error: err instanceof Error ? err.message : 'Unknown error',
    status: 'error',
    ...(failureKind ? { usageMetadata: { failureKind } } : {})
  }
}

async function fetchQuota(
  accessToken: string,
  projectId: string | undefined,
  signal: AbortSignal | undefined
): Promise<ProviderRateLimits> {
  try {
    const res = await getMainHttpClient().fetch(RETRIEVE_QUOTA_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
      body: projectId ? JSON.stringify({ project: projectId }) : '{}',
      signal: requestSignal(signal)
    })
    if (!res.ok) {
      return {
        provider: 'gemini',
        session: null,
        weekly: null,
        updatedAt: Date.now(),
        error: `Quota fetch failed (${res.status})`,
        status: 'error'
      }
    }
    const data: unknown = await res.json()
    const buckets = deduplicateBuckets(
      parseQuotaResponse(data).map((b) => ({ ...buildRateLimitBucket(b), modelId: b.modelId }))
    )
    return {
      provider: 'gemini',
      session: deriveSessionSummary(buckets),
      weekly: null,
      buckets,
      updatedAt: Date.now(),
      error: null,
      status: 'ok'
    }
  } catch (err) {
    return geminiError(err, classifyThrownUsageRequestError(err))
  }
}

function tokenRefreshFailed(): ProviderRateLimits {
  return {
    provider: 'gemini',
    session: null,
    weekly: null,
    updatedAt: Date.now(),
    error: 'Token refresh failed',
    status: 'error'
  }
}

function expiryFrom(expiresIn: number | undefined, fallback: number): number {
  return expiresIn ? Date.now() + expiresIn * 1000 : fallback
}

// OpenCode's auth.json is not ours to rewrite, so a token refreshed from it is kept here until it expires.
let authJsonRefreshed: { refreshToken: string; accessToken: string; expiresAt: number } | null =
  null

async function refreshAuthJsonToken(
  refreshToken: string,
  allowCliOAuth: boolean,
  signal: AbortSignal | undefined
): Promise<string | null> {
  const refreshed = await tryRefreshTokenFromBundle(refreshToken, allowCliOAuth, signal)
  if (!refreshed?.accessToken) {
    return null
  }
  authJsonRefreshed = refreshed.expiresIn
    ? {
        refreshToken,
        accessToken: refreshed.accessToken,
        expiresAt: expiryFrom(refreshed.expiresIn, 0)
      }
    : null
  return refreshed.accessToken
}

async function fetchViaAuthJson(
  auth: GoogleAuthEntry,
  geminiCliOAuthEnabled: boolean,
  signal: AbortSignal | undefined
): Promise<ProviderRateLimits> {
  const refreshToken = (auth.refresh || '').split('|')[0] ?? ''
  let accessToken: string | null = auth.access
  if (auth.expires < Date.now() || !accessToken) {
    const cached = authJsonRefreshed
    accessToken =
      cached?.refreshToken === refreshToken && cached.expiresAt > Date.now()
        ? cached.accessToken
        : await refreshAuthJsonToken(refreshToken, geminiCliOAuthEnabled, signal)
    if (!accessToken) {
      return tokenRefreshFailed()
    }
  }
  const fallbackProjectId =
    (auth.refresh || '').split('|')[1] || (auth.refresh || '').split('|')[2] || undefined
  const projectId =
    (await loadProjectId(accessToken, signal).catch(() => fallbackProjectId)) || undefined
  const result = await fetchQuota(accessToken, projectId, signal)
  if (result.status !== 'error' || !result.error?.includes('401') || signal?.aborted) {
    return result
  }
  const retried = await refreshAuthJsonToken(refreshToken, geminiCliOAuthEnabled, signal)
  if (!retried) {
    return result
  }
  const retryProjectId =
    (await loadProjectId(retried, signal).catch(() => projectId)) || undefined
  return fetchQuota(retried, retryProjectId, signal)
}

async function fetchViaOauthCreds(
  snapshot: GeminiCredentialsSnapshot,
  geminiCliOAuthEnabled: boolean,
  signal: AbortSignal | undefined
): Promise<ProviderRateLimits> {
  let current = snapshot
  // Gemini CLI may sign in or out meanwhile; only an unchanged file takes the refreshed token.
  const refresh = async (): Promise<string | null> => {
    const refreshed = await tryRefreshTokenFromBundle(
      current.credentials.refresh_token,
      geminiCliOAuthEnabled,
      signal
    )
    if (!refreshed?.accessToken || signal?.aborted) {
      return null
    }
    const credentials: GeminiCredentials = {
      ...current.credentials,
      access_token: refreshed.accessToken,
      expiry_date: expiryFrom(refreshed.expiresIn, current.credentials.expiry_date)
    }
    current = (await saveGeminiCredentials(credentials, current.raw)) ?? { ...current, credentials }
    return refreshed.accessToken
  }
  let accessToken: string | null = current.credentials.access_token
  if (current.credentials.expiry_date < Date.now()) {
    accessToken = await refresh()
    if (!accessToken) {
      return tokenRefreshFailed()
    }
  }
  const projectId = (await loadProjectId(accessToken, signal).catch(() => undefined)) || undefined
  const result = await fetchQuota(accessToken, projectId, signal)
  if (result.status !== 'error' || !result.error?.includes('401') || signal?.aborted) {
    return result
  }
  const retried = await refresh()
  if (!retried) {
    return result
  }
  const retryProjectId = (await loadProjectId(retried, signal).catch(() => projectId)) || undefined
  return fetchQuota(retried, retryProjectId, signal)
}

export async function fetchGeminiRateLimits(
  geminiCliOAuthEnabled = false,
  signal?: AbortSignal
): Promise<ProviderRateLimits> {
  const snapshot = await readGeminiCredentials().catch(() => null)
  const hasLocalCreds = snapshot !== null
  if (!geminiCliOAuthEnabled && !hasLocalCreds) {
    return {
      provider: 'gemini',
      session: null,
      weekly: null,
      updatedAt: Date.now(),
      error: 'Gemini CLI OAuth is disabled in settings',
      status: 'unavailable'
    }
  }

  try {
    const authJson = await readAuthJson()
    if (authJson?.google?.type === 'oauth') {
      return await fetchViaAuthJson(authJson.google, geminiCliOAuthEnabled || hasLocalCreds, signal)
    }
    if (!snapshot) {
      return {
        provider: 'gemini',
        session: null,
        weekly: null,
        updatedAt: Date.now(),
        error: 'Gemini CLI credentials not found',
        status: 'unavailable'
      }
    }
    return await fetchViaOauthCreds(snapshot, geminiCliOAuthEnabled || hasLocalCreds, signal)
  } catch (err) {
    return geminiError(err)
  }
}

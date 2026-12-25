import { beforeEach, describe, expect, it, vi } from 'vitest'
import type * as GeminiOAuthSources from './gemini-oauth-sources'
import { loadProjectId } from './gemini-oauth-sources'
import { fetchGeminiRateLimits } from './gemini-usage-fetcher'
import { resolveProviderUsagePolicy } from '../../../providers/accounts/provider-usage-policy'
import { hasUsageProviderSettingsForProvider } from '../../../../renderer/src/components/status-bar/composition/status-bar-provider-visibility'

const fetchMock = vi.hoisted(() => vi.fn())

vi.mock('../../../network/http-client', () => ({
  getMainHttpClient: () => ({ fetch: fetchMock })
}))

const readGeminiCredentialsMock = vi.hoisted(() => vi.fn())
const readAuthJsonMock = vi.hoisted(() => vi.fn())

vi.mock('./gemini-oauth-sources', async (importOriginal) => {
  const actual = await importOriginal<typeof GeminiOAuthSources>()
  return {
    ...actual,
    readGeminiCredentials: readGeminiCredentialsMock,
    readAuthJson: readAuthJsonMock
  }
})

describe('gemini-oauth-sources loadProjectId', () => {
  beforeEach(() => {
    fetchMock.mockReset()
  })

  it('returns cloudaicompanionProject when present in API response', async () => {
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ cloudaicompanionProject: 'test-project-123' })
    })

    const projectId = await loadProjectId('access-token-abc')
    expect(projectId).toBe('test-project-123')
  })

  it('returns undefined without throwing when cloudaicompanionProject is absent (e.g. Google Workspace users)', async () => {
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ allowedTiers: ['tier-standard'], isWorkspaceUser: true })
    })

    const projectId = await loadProjectId('access-token-abc')
    expect(projectId).toBeUndefined()
  })

  it('throws when the loadCodeAssist response is not ok', async () => {
    fetchMock.mockResolvedValueOnce({
      ok: false,
      status: 403
    })

    await expect(loadProjectId('access-token-abc')).rejects.toThrow(/HTTP 403/)
  })
})

describe('gemini-usage-fetcher', () => {
  beforeEach(() => {
    fetchMock.mockReset()
    readGeminiCredentialsMock.mockReset()
    readAuthJsonMock.mockReset()
  })

  it('returns unavailable when geminiCliOAuthEnabled is false and no credentials on disk', async () => {
    readGeminiCredentialsMock.mockResolvedValue(null)
    readAuthJsonMock.mockResolvedValue(null)

    const result = await fetchGeminiRateLimits(false)
    expect(result.status).toBe('unavailable')
    expect(result.error).toBe('Gemini CLI OAuth is disabled in settings')
  })

  it('fetches quota when credentials exist even if geminiCliOAuthEnabled is false', async () => {
    readAuthJsonMock.mockResolvedValue(null)
    readGeminiCredentialsMock.mockResolvedValue({
      credentials: {
        access_token: 'valid-access-token',
        refresh_token: 'valid-refresh-token',
        expiry_date: Date.now() + 3600_000
      },
      raw: '{}'
    })

    // 1st call: loadCodeAssist returns no project
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ isWorkspaceUser: true })
    })

    // 2nd call: retrieveUserQuota succeeds with empty body '{}'
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        buckets: [
          {
            remainingFraction: 0.85,
            resetTime: new Date(Date.now() + 3600_000).toISOString(),
            modelId: 'gemini-2.5-pro'
          },
          {
            remainingFraction: 0.95,
            resetTime: new Date(Date.now() + 3600_000).toISOString(),
            modelId: 'gemini-2.5-flash'
          }
        ]
      })
    })

    const result = await fetchGeminiRateLimits(false)
    expect(result.status).toBe('ok')
    expect(result.buckets).toHaveLength(2)
    expect(result.buckets?.[0]?.name).toBe('Pro')
    expect(result.buckets?.[1]?.name).toBe('Flash')

    // Verify retrieveUserQuota was called with '{}' since projectId was undefined
    expect(fetchMock).toHaveBeenCalledTimes(2)
    const quotaCall = fetchMock.mock.calls[1]
    expect(quotaCall[1].body).toBe('{}')
  })

  it('sends project in request body when projectId is returned', async () => {
    readAuthJsonMock.mockResolvedValue(null)
    readGeminiCredentialsMock.mockResolvedValue({
      credentials: {
        access_token: 'valid-access-token',
        refresh_token: 'valid-refresh-token',
        expiry_date: Date.now() + 3600_000
      },
      raw: '{}'
    })

    // 1st call: loadCodeAssist returns project
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ cloudaicompanionProject: 'my-custom-project' })
    })

    // 2nd call: retrieveUserQuota
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        buckets: [
          {
            remainingFraction: 0.7,
            resetTime: new Date(Date.now() + 3600_000).toISOString(),
            modelId: 'gemini-2.5-pro'
          }
        ]
      })
    })

    const result = await fetchGeminiRateLimits(true)
    expect(result.status).toBe('ok')
    expect(fetchMock).toHaveBeenCalledTimes(2)
    const quotaCall = fetchMock.mock.calls[1]
    expect(quotaCall[1].body).toBe(JSON.stringify({ project: 'my-custom-project' }))
  })
})

describe('resolveProviderUsagePolicy for gemini', () => {
  it('enables polling when usageSurfaceShown is true', () => {
    const policy = resolveProviderUsagePolicy(
      'gemini',
      { disabledTuiAgents: [], claudeManagedAccounts: [], codexManagedAccounts: [] },
      { statusBarVisible: true, statusBarItems: ['gemini'] },
      { hasPairedViewer: false, nativeChatPreview: false }
    )
    expect(policy).toBe('enabled')
  })

  it('enables polling when gemini is an enabled TUI agent even if surface is hidden', () => {
    const policy = resolveProviderUsagePolicy(
      'gemini',
      { disabledTuiAgents: [], claudeManagedAccounts: [], codexManagedAccounts: [] },
      { statusBarVisible: false, statusBarItems: [] },
      { hasPairedViewer: false, nativeChatPreview: false }
    )
    expect(policy).toBe('enabled')
  })

  it('disables polling when gemini is disabled as agent and surface is hidden', () => {
    const policy = resolveProviderUsagePolicy(
      'gemini',
      { disabledTuiAgents: ['gemini'], claudeManagedAccounts: [], codexManagedAccounts: [] },
      { statusBarVisible: false, statusBarItems: [] },
      { hasPairedViewer: false, nativeChatPreview: false }
    )
    expect(policy).toBe('disabled')
  })
})

describe('hasUsageProviderSettingsForProvider for gemini', () => {
  it('returns true when geminiCliOAuthEnabled is true', () => {
    expect(hasUsageProviderSettingsForProvider('gemini', { geminiCliOAuthEnabled: true })).toBe(true)
  })

  it('returns true when geminiCliOAuthEnabled is undefined (default)', () => {
    expect(hasUsageProviderSettingsForProvider('gemini', {})).toBe(true)
  })

  it('returns false when geminiCliOAuthEnabled is explicitly false', () => {
    expect(hasUsageProviderSettingsForProvider('gemini', { geminiCliOAuthEnabled: false })).toBe(false)
  })
})

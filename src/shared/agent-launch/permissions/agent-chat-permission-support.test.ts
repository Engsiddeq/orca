import { describe, expect, it } from 'vitest'
import type { AgentChatPermissionChoice } from './agent-chat-permission-mode'
import {
  NATIVE_CHAT_AGENTS,
  agentChatPermissionModes,
  savedChatPermissionMode,
  type NativeChatAgent
} from './agent-chat-permission-support'
import { switchedChatPermissionMode } from './agent-chat-switch-permission'

const ALL_CHOICES = [
  'ask',
  'accept-edits',
  'auto',
  'full-access',
  'own'
] as const satisfies readonly AgentChatPermissionChoice[]

const FALLBACKS: Partial<
  Record<NativeChatAgent, Partial<Record<AgentChatPermissionChoice, AgentChatPermissionChoice>>>
> = {
  codex: { 'accept-edits': 'ask' },
  copilot: { 'accept-edits': 'ask' },
  kimi: { 'accept-edits': 'ask' },
  goose: { 'accept-edits': 'ask' },
  droid: { 'accept-edits': 'ask' },
  hermes: { auto: 'ask' },
  grok: { 'accept-edits': 'ask', auto: 'ask' },
  opencode: { 'accept-edits': 'ask', auto: 'ask' },
  opencode2: { 'accept-edits': 'ask', auto: 'ask' },
  omp: { 'accept-edits': 'ask', auto: 'ask' },
  cursor: { 'accept-edits': 'ask', auto: 'ask' },
  kiro: { 'accept-edits': 'ask', auto: 'ask' },
  kilo: { 'accept-edits': 'ask', auto: 'ask' },
  'mimo-code': { 'accept-edits': 'ask', auto: 'ask' },
  gemini: { 'accept-edits': 'ask', auto: 'ask' },
  cline: { 'accept-edits': 'ask', auto: 'ask' },
  dsh: { 'accept-edits': 'ask', auto: 'ask' },
  'qoder-cn': { 'accept-edits': 'ask', auto: 'ask' }
}

describe('savedChatPermissionMode', () => {
  it('keeps every supported mode including full-access across all native chat agents and falls back only unsupported modes to ask', () => {
    const agentsWithModes: NativeChatAgent[] = []
    const agentsWithoutModes: NativeChatAgent[] = []

    for (const agent of NATIVE_CHAT_AGENTS) {
      const support = agentChatPermissionModes(agent)
      if (!support) {
        agentsWithoutModes.push(agent)
        continue
      }
      agentsWithModes.push(agent)
      for (const choice of ALL_CHOICES) {
        const expected = FALLBACKS[agent]?.[choice] ?? choice
        expect(savedChatPermissionMode(support, choice), `${agent} <- ${choice}`).toBe(expected)
      }
    }

    expect(agentsWithModes).toHaveLength(23)
    expect(agentsWithoutModes).toEqual(['pi', 'aug'])
  })
})

describe('switchedChatPermissionMode for Gemini', () => {
  it('maps permission modes when switching to Gemini', () => {
    // Current mode is 'ask' -> 'ask'
    expect(
      switchedChatPermissionMode('gemini', undefined, { provider: 'claude', permissionMode: 'ask' })
    ).toBe('ask')

    // Current mode is 'auto' (unsupported by Gemini ACP) -> falls back to 'ask'
    expect(
      switchedChatPermissionMode('gemini', undefined, { provider: 'claude', permissionMode: 'auto' })
    ).toBe('ask')

    // Current mode is 'accept-edits' (unsupported by Gemini ACP) -> falls back to 'ask'
    expect(
      switchedChatPermissionMode('gemini', undefined, {
        provider: 'claude',
        permissionMode: 'accept-edits'
      })
    ).toBe('ask')

    // Current mode is 'full-access' -> preserved as 'full-access'
    expect(
      switchedChatPermissionMode('gemini', undefined, {
        provider: 'claude',
        permissionMode: 'full-access'
      })
    ).toBe('full-access')

    // Current mode is 'own' -> preserved as 'own'
    expect(
      switchedChatPermissionMode('gemini', undefined, { provider: 'claude', permissionMode: 'own' })
    ).toBe('own')
  })

  it('respects picked permission modes when switching to Gemini if compatible', () => {
    // Picking 'ask' when current is 'full-access' (narrowing) -> 'ask'
    expect(
      switchedChatPermissionMode('gemini', 'ask', {
        provider: 'claude',
        permissionMode: 'full-access'
      })
    ).toBe('ask')

    // Picking 'full-access' when current is 'full-access' -> 'full-access'
    expect(
      switchedChatPermissionMode('gemini', 'full-access', {
        provider: 'claude',
        permissionMode: 'full-access'
      })
    ).toBe('full-access')

    // Picking 'auto' when switching to Gemini (unsupported) -> falls back to compatible current mode
    expect(
      switchedChatPermissionMode('gemini', 'auto', {
        provider: 'claude',
        permissionMode: 'full-access'
      })
    ).toBe('full-access')

    expect(
      switchedChatPermissionMode('gemini', 'auto', {
        provider: 'claude',
        permissionMode: 'ask'
      })
    ).toBe('ask')
  })

  it('maps permission modes when switching from Gemini to other agents', () => {
    // Gemini 'full-access' switches to Claude 'full-access'
    expect(
      switchedChatPermissionMode('claude', undefined, {
        provider: 'gemini',
        permissionMode: 'full-access'
      })
    ).toBe('full-access')

    // Gemini 'ask' switches to Claude 'ask'
    expect(
      switchedChatPermissionMode('claude', undefined, {
        provider: 'gemini',
        permissionMode: 'ask'
      })
    ).toBe('ask')
  })

  it('honors configured agent permission overrides when switching to Gemini', () => {
    // Configured cap of 'ask' with agentOverride caps current 'full-access' to 'ask'
    expect(
      switchedChatPermissionMode(
        'gemini',
        undefined,
        { provider: 'claude', permissionMode: 'full-access' },
        { mode: 'ask', agentOverride: true }
      )
    ).toBe('ask')
  })
})

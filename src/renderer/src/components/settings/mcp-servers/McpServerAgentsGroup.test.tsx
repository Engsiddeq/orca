// @vitest-environment happy-dom

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { McpServerView } from '../../../runtime/mcp-servers/mcp-servers-client'
import { allowMcpAgentFile, setMcpServerAgent } from '../../../runtime/mcp-servers/mcp-servers-client'
import { McpServerAgentsGroup } from './McpServerAgentsGroup'

const confirmMock = vi.fn()

vi.mock('../../dismiss/confirmation/confirmation-dialog-context', () => ({
  useConfirmationDialog: () => confirmMock
}))

vi.mock('../../../runtime/mcp-servers/mcp-servers-client', () => ({
  allowMcpAgentFile: vi.fn(),
  setMcpServerAgent: vi.fn()
}))

vi.mock('./mcp-server-change-toast', () => ({
  showMcpServerChangeToast: vi.fn()
}))

describe('McpServerAgentsGroup', () => {
  const target = { kind: 'local' as const }
  const baseServer: McpServerView = {
    id: 'server-001',
    name: 'test-server',
    detail: 'node server.js',
    transport: 'command',
    remote: false,
    agentsOff: ['gemini'],
    workspaces: { later: true, on: [], off: [] },
    sharedProcess: false
  }

  beforeEach(() => {
    vi.clearAllMocks()
    confirmMock.mockResolvedValue(true)
  })

  afterEach(() => {
    cleanup()
  })

  it('renders Gemini switch and prompts for consent with ~/.gemini/settings.json when turned on', async () => {
    render(
      <McpServerAgentsGroup
        target={target}
        server={baseServer}
        agents={['claude', 'gemini']}
        agentFiles={{ grok: false, cursor: false, droid: false, antigravity: false, gemini: false }}
        agentProblems={undefined}
      />
    )

    const geminiSwitch = screen.getByRole('switch', { name: 'Gemini' })
    expect(geminiSwitch).toBeDefined()
    expect(geminiSwitch.getAttribute('aria-checked')).toBe('false')

    fireEvent.click(geminiSwitch)

    await waitFor(() => {
      expect(confirmMock).toHaveBeenCalledTimes(1)
    })

    const callArgs = confirmMock.mock.calls[0]?.[0]
    expect(callArgs.title).toContain('Gemini')
    expect(callArgs.description).toContain('~/.gemini/settings.json')

    await waitFor(() => {
      expect(allowMcpAgentFile).toHaveBeenCalledWith(target, 'gemini', true)
      expect(setMcpServerAgent).toHaveBeenCalledWith(target, 'server-001', 'gemini', true)
    })
  })

  it('directly enables Gemini without consent dialog when consent was already granted', async () => {
    render(
      <McpServerAgentsGroup
        target={target}
        server={baseServer}
        agents={['claude', 'gemini']}
        agentFiles={{ grok: false, cursor: false, droid: false, antigravity: false, gemini: true }}
        agentProblems={undefined}
      />
    )

    const geminiSwitch = screen.getByRole('switch', { name: 'Gemini' })
    fireEvent.click(geminiSwitch)

    await waitFor(() => {
      expect(confirmMock).not.toHaveBeenCalled()
      expect(setMcpServerAgent).toHaveBeenCalledWith(target, 'server-001', 'gemini', true)
    })
  })

  it('turns Gemini off without consent prompt', async () => {
    const activeServer: McpServerView = {
      ...baseServer,
      agentsOff: []
    }

    render(
      <McpServerAgentsGroup
        target={target}
        server={activeServer}
        agents={['claude', 'gemini']}
        agentFiles={{ grok: false, cursor: false, droid: false, antigravity: false, gemini: true }}
        agentProblems={undefined}
      />
    )

    const geminiSwitch = screen.getByRole('switch', { name: 'Gemini' })
    expect(geminiSwitch.getAttribute('aria-checked')).toBe('true')

    fireEvent.click(geminiSwitch)

    await waitFor(() => {
      expect(confirmMock).not.toHaveBeenCalled()
      expect(setMcpServerAgent).toHaveBeenCalledWith(target, 'server-001', 'gemini', false)
    })
  })
})

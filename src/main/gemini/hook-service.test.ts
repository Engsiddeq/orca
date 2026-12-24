import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import type * as NodeOs from 'node:os'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { wrapWindowsBatchHookCommand } from '../agent-hooks/installation/commands/windows-direct-cmd-hook-command'
import { collectFootprintCandidates } from '../agent-hooks/installation/local-agent-hook-footprint-candidates'
import { localDiskSftp } from '../agent-hooks/installation/remote/local-disk-sftp.test-fixture'
import {
  WINDOWS_HOOK_ENDPOINT_LOAD_COMMAND,
  buildWindowsHookEnvironmentGuardLines
} from '../agent-hooks/installation/scripts/hook-stdin-contract'
import { buildWindowsAgentHookPostCommand } from '../agent-hooks/installation/commands/windows-agent-hook-post-command'
import {
  agentArgsSetPermission,
  agentPermissionArgsForLaunch,
  analyzeAgentChoiceWords,
  optionName,
  permissionOptionInventory
} from '../../shared/agent-launch/permissions/agent-permission-args'
import { geminiHookService, getManagedScript } from './hook-service'

const { homedirMock } = vi.hoisted(() => ({ homedirMock: vi.fn<() => string>() }))

vi.mock('node:os', async (importOriginal) => {
  const actual = await importOriginal<typeof NodeOs>()
  return {
    ...actual,
    homedir: homedirMock
  }
})

const GEMINI_EVENTS = ['BeforeAgent', 'AfterAgent', 'AfterTool', 'BeforeTool'] as const

describe('GeminiHookService Windows batch script generation', () => {
  let homeDir: string

  beforeEach(() => {
    homeDir = mkdtempSync(join(tmpdir(), 'orca-gemini-win-'))
    homedirMock.mockReturnValue(homeDir)
  })

  afterEach(() => {
    vi.restoreAllMocks()
    rmSync(homeDir, { recursive: true, force: true })
  })

  it('generates a Windows batch script with CRLF endings, immediate JSON reply, and environment guards', () => {
    const platform = vi.spyOn(process, 'platform', 'get').mockReturnValue('win32')
    try {
      const script = getManagedScript('local')

      expect(script).toContain('\r\n')
      expect(script.endsWith('\r\n')).toBe(true)

      // Must start with echo off and disable delayed expansion to protect paths with !.
      expect(script).toContain('@echo off\r\nsetlocal DisableDelayedExpansion')

      // Must reply with valid JSON before guards can exit so Gemini always receives valid hook JSON.
      expect(script).toContain('setlocal DisableDelayedExpansion\r\necho {}\r\n')

      // Must load endpoint credentials for PTYs outliving restart.
      expect(script).toContain(WINDOWS_HOOK_ENDPOINT_LOAD_COMMAND)

      // Must include environment guards.
      for (const guardLine of buildWindowsHookEnvironmentGuardLines()) {
        expect(script).toContain(guardLine)
      }

      // Must post events to the Gemini hook endpoint.
      expect(script).toContain(buildWindowsAgentHookPostCommand('gemini'))
      expect(script).toContain('/hook/gemini')

      // Must terminate cleanly.
      expect(script).toContain('exit /b 0\r\n')
    } finally {
      platform.mockRestore()
    }
  })

  it('generates POSIX shell script when requested regardless of platform', () => {
    const script = getManagedScript('posix')

    expect(script.startsWith('#!/bin/sh\n')).toBe(true)
    expect(script).toContain('printf "{}\\n"')
    expect(script).toContain('/hook/gemini')
    expect(script).toContain('exit 0\n')
  })

  it('installs gemini-hook.cmd on Windows and registers wrapWindowsBatchHookCommand for every event', () => {
    const platform = vi.spyOn(process, 'platform', 'get').mockReturnValue('win32')
    try {
      const status = geminiHookService.install()
      expect(status.state).toBe('installed')
      expect(status.managedHooksPresent).toBe(true)

      const scriptPath = join(homeDir, '.orca', 'agent-hooks', 'gemini-hook.cmd')
      expect(existsSync(scriptPath)).toBe(true)

      const writtenScript = readFileSync(scriptPath, 'utf8')
      expect(writtenScript).toBe(getManagedScript('local'))

      const configPath = join(homeDir, '.gemini', 'settings.json')
      expect(existsSync(configPath)).toBe(true)

      const config = JSON.parse(readFileSync(configPath, 'utf8'))
      const expectedCommand = wrapWindowsBatchHookCommand(scriptPath)

      for (const eventName of GEMINI_EVENTS) {
        const definitions = config.hooks?.[eventName]
        expect(definitions).toBeDefined()
        const commands = definitions.flatMap((d: { hooks?: { command: string }[] }) =>
          (d.hooks ?? []).map((h) => h.command)
        )
        expect(commands).toContain(expectedCommand)
      }

      expect(geminiHookService.getStatus()).toMatchObject({
        state: 'installed',
        managedHooksPresent: true,
        detail: null
      })
    } finally {
      platform.mockRestore()
    }
  })

  it('preserves user-authored hooks on install and removes managed hooks cleanly on remove', () => {
    const platform = vi.spyOn(process, 'platform', 'get').mockReturnValue('win32')
    try {
      const configDir = join(homeDir, '.gemini')
      mkdirSync(configDir, { recursive: true })
      const configPath = join(configDir, 'settings.json')

      writeFileSync(
        configPath,
        JSON.stringify({
          theme: 'Dark',
          hooks: {
            BeforeAgent: [{ hooks: [{ type: 'command', command: 'echo user-before-agent' }] }],
            PreToolUse: [{ hooks: [{ type: 'command', command: 'echo user-pre-tool' }] }]
          }
        })
      )

      geminiHookService.install()
      const afterInstall = JSON.parse(readFileSync(configPath, 'utf8'))

      // Preserves theme and user hooks.
      expect(afterInstall.theme).toBe('Dark')
      expect(afterInstall.hooks.PreToolUse).toEqual([
        { hooks: [{ type: 'command', command: 'echo user-pre-tool' }] }
      ])
      expect(afterInstall.hooks.BeforeAgent[0]).toEqual({
        hooks: [{ type: 'command', command: 'echo user-before-agent' }]
      })

      // Removal cleans up managed hooks while keeping user hooks.
      const removeStatus = geminiHookService.remove()
      expect(removeStatus.state).toBe('not_installed')
      expect(removeStatus.managedHooksPresent).toBe(false)

      const afterRemove = JSON.parse(readFileSync(configPath, 'utf8'))
      expect(afterRemove.theme).toBe('Dark')
      expect(afterRemove.hooks.PreToolUse).toEqual([
        { hooks: [{ type: 'command', command: 'echo user-pre-tool' }] }
      ])
      expect(afterRemove.hooks.BeforeAgent).toEqual([
        { hooks: [{ type: 'command', command: 'echo user-before-agent' }] }
      ])
      expect(afterRemove.hooks.AfterAgent).toBeUndefined()
      expect(afterRemove.hooks.AfterTool).toBeUndefined()
      expect(afterRemove.hooks.BeforeTool).toBeUndefined()
    } finally {
      platform.mockRestore()
    }
  })
})

describe('local-agent-hook-footprint-candidates Gemini entries', () => {
  it.each(['win32', 'linux', 'darwin'] as const)(
    'lists .gemini/settings.json among footprint candidates for %s',
    (platform) => {
      const testHome = platform === 'win32' ? 'C:\\Users\\test' : '/home/test'
      const candidates = collectFootprintCandidates(testHome, {}, platform)
      const expectedSettingsPath = join(testHome, '.gemini', 'settings.json')
      const expectedBakPath = join(testHome, '.gemini', 'settings.json.bak')

      const settingsProbe = candidates.fileProbes.find(
        (p) => p.path.toLowerCase() === expectedSettingsPath.toLowerCase()
      )
      expect(settingsProbe).toBeDefined()
      expect(settingsProbe?.presenceOnly).toBe(false)

      const bakProbe = candidates.fileProbes.find(
        (p) => p.path.toLowerCase() === expectedBakPath.toLowerCase()
      )
      expect(bakProbe).toBeDefined()
      expect(bakProbe?.presenceOnly).toBe(false)
    }
  )
})

describe('Gemini --approval-mode tokenization in agent-permission-args', () => {
  it('registers --approval-mode as a carrier and value option for Gemini', () => {
    const inventory = permissionOptionInventory('gemini')
    expect(inventory.carriers.has('--approval-mode')).toBe(true)
    expect(inventory.carriers.has('-y')).toBe(true)
    expect(inventory.carriers.has('--yolo')).toBe(true)
    expect(inventory.values.has('--approval-mode')).toBe(true)
  })

  it('resolves optionName for --approval-mode and inline values', () => {
    expect(optionName('gemini', '--approval-mode')).toBe('--approval-mode')
    expect(optionName('gemini', '--approval-mode=plan')).toBe('--approval-mode')
    expect(optionName('gemini', '--approval-mode=auto')).toBe('--approval-mode')
    expect(optionName('gemini', '--approval-mode=default')).toBe('--approval-mode')
  })

  it('tokenizes --approval-mode into option and value roles for separate arguments', () => {
    const analyzed = analyzeAgentChoiceWords('gemini', ['--approval-mode', 'plan'])
    expect(analyzed.roles).toEqual(['option:--approval-mode', 'value:--approval-mode'])
    expect(analyzed.carrier).toBe(true)
    expect(analyzed.carrierIndices).toEqual([0])
  })

  it('tokenizes inline --approval-mode=value as a single carrier option', () => {
    const analyzed = analyzeAgentChoiceWords('gemini', ['--approval-mode=auto'])
    expect(analyzed.roles).toEqual(['option:--approval-mode'])
    expect(analyzed.carrier).toBe(true)
    expect(analyzed.carrierIndices).toEqual([0])
  })

  it('tokenizes --approval-mode alongside other options without marking roles uncertain', () => {
    const tokens = ['--model', 'gemini-2.5-pro', '--approval-mode', 'yolo']
    const analyzed = analyzeAgentChoiceWords('gemini', tokens)
    expect(analyzed.roles).toEqual([
      'option:--model',
      'value:--model',
      'option:--approval-mode',
      'value:--approval-mode'
    ])
    expect(analyzed.carrier).toBe(true)
    expect(analyzed.carrierIndices).toEqual([2])
  })

  it('detects permission configuration via agentArgsSetPermission for all Gemini permission forms', () => {
    expect(agentArgsSetPermission('gemini', '--approval-mode plan')).toBe(true)
    expect(agentArgsSetPermission('gemini', '--approval-mode=auto')).toBe(true)
    expect(agentArgsSetPermission('gemini', '--approval-mode default')).toBe(true)
    expect(agentArgsSetPermission('gemini', '-y')).toBe(true)
    expect(agentArgsSetPermission('gemini', '--yolo')).toBe(true)
    expect(agentArgsSetPermission('gemini', '--model gemini-2.5-pro')).toBe(false)
    expect(agentArgsSetPermission('gemini', '')).toBe(false)
    expect(agentArgsSetPermission('gemini', null)).toBe(false)
  })

  it('suppresses launch permission argument injection when user arguments already pass --approval-mode', () => {
    expect(agentPermissionArgsForLaunch('gemini', 'full-access', '--model gemini-2.5-pro')).toBe(
      '--yolo'
    )
    expect(agentPermissionArgsForLaunch('gemini', 'full-access', '--approval-mode plan')).toBeNull()
    expect(agentPermissionArgsForLaunch('gemini', 'full-access', '--approval-mode=auto')).toBeNull()
    expect(agentPermissionArgsForLaunch('gemini', 'full-access', '-y')).toBeNull()
    expect(agentPermissionArgsForLaunch('gemini', 'full-access', '--yolo')).toBeNull()
    expect(agentPermissionArgsForLaunch('gemini', 'own', '--model gemini-2.5-pro')).toBe('')
  })
})

describe.skipIf(process.platform === 'win32')('remote Gemini hook install', () => {
  let home = ''
  let settingsPath = ''
  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), 'gemini-remote-hooks-'))
    mkdirSync(join(home, '.gemini'))
    settingsPath = join(home, '.gemini', 'settings.json')
  })
  afterEach(() => rmSync(home, { recursive: true, force: true }))

  it('re-merges onto a settings save that lands while Orca installs its hooks', async () => {
    writeFileSync(settingsPath, JSON.stringify({ theme: 'Default' }))
    let saved = false
    const racingSftp = localDiskSftp({
      onBeforeWrite: (path) => {
        // The user's save lands right before Orca publishes its staged settings file.
        if (!saved && path.startsWith(join(home, '.gemini', '.'))) {
          saved = true
          writeFileSync(settingsPath, JSON.stringify({ theme: 'Dark', mcpServers: { a: {} } }))
        }
      }
    })

    expect(await geminiHookService.installRemote(racingSftp, home)).toMatchObject({
      state: 'installed'
    })
    const settings = JSON.parse(readFileSync(settingsPath, 'utf8'))
    expect(settings).toMatchObject({ theme: 'Dark', mcpServers: { a: {} } })
    expect(Object.keys(settings.hooks).sort()).toEqual([
      'AfterAgent',
      'AfterTool',
      'BeforeAgent',
      'BeforeTool'
    ])
  })
})

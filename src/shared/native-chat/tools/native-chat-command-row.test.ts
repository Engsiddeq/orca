import { describe, expect, it } from 'vitest'
import { nativeChatCommandRow } from './native-chat-command-row'
import { nativeChatToolOutputText } from './native-chat-tool-output'
import { unwrapPowerShellCommand } from './native-chat-tool-preview-prefix'
import { nativeChatLoneRunCommand } from './native-chat-tool-run-sentence'

const words = (input: unknown, name = 'Bash') => nativeChatCommandRow(name, input)?.text

describe('nativeChatCommandRow', () => {
  it("says the agent's description, else what the command runs", () => {
    const command = 'cd /repo; TOOL="${TOOL:-make}"; "$TOOL" web'
    expect(nativeChatCommandRow('Bash', { command, description: ' Build the\n web app ' })).toEqual(
      { text: 'Build the web app', described: true, command, detail: command }
    )
    expect(nativeChatCommandRow('Bash', { command })).toEqual({
      text: 'TOOL="${TOOL:-make}"; "$TOOL" web',
      described: false,
      command,
      detail: command
    })
    expect(nativeChatCommandRow('Bash', { command: 'git status' })?.detail).toBeNull()
  })

  it('drops only a description that is empty, not text, or the command again', () => {
    const command = 'cd /repo && make'
    for (const description of ['', '  ', 7, null, 'cd /repo  && make', '`cd /repo && make`']) {
      expect(words({ command, description })).toBe('make')
    }
    for (const description of ['Install deps; build', 'Run `pnpm test`', '.env check']) {
      expect(words({ command, description })).toBe(description)
    }
  })

  it('never strips code that runs', () => {
    for (const command of [
      'cd "$(evil | sh)" && ls',
      'cd "/a`evil`" && ls',
      'cd <(evil) && ls',
      'cd =(evil) && ls',
      'cd (evil); ls',
      'cd "a"(evil); ls',
      'cd /tmp/x>/etc/evil && ls',
      'cd /a || evil; ls',
      'cd /a & evil && ls',
      'TOKEN=$(evil) ls',
      'PATH=/evil:$PATH npm test',
      'set -e; evil',
      'set -- $(evil)\nls',
      'set -e $(evil)\nls',
      '# note \\\nevil\nls'
    ]) {
      expect(words({ command }), command).toContain('evil')
    }
  })

  it.each([
    ['cd /tmp/demo\necho start\nrm -rf build', 'echo start …'],
    ['# check status\r\ngit status', 'git status'],
    ['set -euo pipefail\ncd "/a b"\nrm -rf x', 'rm -rf x'],
    ["cat <<'EOF'\nbody\nEOF", "cat <<'EOF' …"],
    ['cd /repo && \\\n  pnpm build \\\r\n  --filter web', 'pnpm build --filter web'],
    ['echo a \\\n\nrm -rf b', 'echo a …'],
    ['pnpm build && cd dist && ls', 'pnpm build && cd dist && ls'],
    ['cd "C:\\Program Files (x86)\\app" && npm test', 'npm test'],
    ['cd /repo', 'cd /repo'],
    ['cd\nmake', 'cd …'],
    ['# only a note', '# only a note'],
    ['cd /repo\n# note', 'cd /repo …'],
    ['X=1', 'X=1']
  ])('shows the first real line of %j, and that more follow', (command, expected) => {
    expect(words({ command })).toBe(expected)
  })

  it('unwraps the shell before cutting, however long the cd', () => {
    const cd = `cd /${'long-folder/'.repeat(20)}repo`
    expect(words({ command: `${cd} && make web` })).toBe('make web')
    expect(words({ command: `/bin/zsh -lc '${cd} && make web'` })).toBe('make web')
    expect(words({ command: String.raw`pwsh.exe -Command 'cd C:\repo; npm test'` }, 'shell')).toBe(
      'npm test'
    )
  })

  it('unwraps Windows PowerShell commands and preserves command detail for disclosure', () => {
    const psCommand =
      String.raw`"C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -Command 'cd C:\repo; npm test'`
    expect(nativeChatCommandRow('shell', { command: psCommand })).toEqual({
      text: 'npm test',
      described: false,
      command: psCommand,
      detail: psCommand
    })

    const withDescription = {
      command: 'powershell.exe -NoProfile -Command "npm test"',
      description: 'Run unit test suite'
    }
    expect(nativeChatCommandRow('shell', withDescription)).toEqual({
      text: 'Run unit test suite',
      described: true,
      command: withDescription.command,
      detail: withDescription.command
    })
  })

  it('bounds a huge command or description without splitting a character', () => {
    expect(words({ command: 'x'.repeat(100_000) })).toBe(`${'x'.repeat(400)}…`)
    expect(words({ command: 'ls', description: `${'a'.repeat(399)}😀 end` })).toBe(
      `${'a'.repeat(399)}…`
    )
  })

  it('has no row without a command', () => {
    expect(nativeChatCommandRow('Bash', { command: ' ', description: 'Build' })).toBeNull()
  })
})

describe('unwrapPowerShellCommand', () => {
  it('strips PowerShell wrappers on Windows with various flags', () => {
    expect(unwrapPowerShellCommand("powershell.exe -NoProfile -Command 'git status'")).toBe(
      'git status'
    )
    expect(
      unwrapPowerShellCommand(
        "powershell.exe -NoLogo -NoProfile -NonInteractive -Command 'npm test'"
      )
    ).toBe('npm test')
    expect(unwrapPowerShellCommand('pwsh.exe -Command "Get-ChildItem"')).toBe('Get-ChildItem')
    expect(unwrapPowerShellCommand("powershell.exe -c 'echo hello'")).toBe('echo hello')
  })

  it('handles absolute Windows paths with quotes', () => {
    const winPs =
      String.raw`"C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -Command 'pnpm run tc'`
    expect(unwrapPowerShellCommand(winPs)).toBe('pnpm run tc')

    const pwsh7 = String.raw`'C:\Program Files\PowerShell\7\pwsh.exe' -NoProfile -c "pnpm test"`
    expect(unwrapPowerShellCommand(pwsh7)).toBe('pnpm test')
  })

  it('keeps raw command when it is not a standalone wrapped script', () => {
    expect(unwrapPowerShellCommand("powershell.exe -NoProfile -Command 'git status' | more")).toBe(
      "powershell.exe -NoProfile -Command 'git status' | more"
    )
    expect(unwrapPowerShellCommand('pwsh -File task.ps1')).toBe('pwsh -File task.ps1')
    expect(unwrapPowerShellCommand('pwsh -Command -')).toBe('pwsh -Command -')
    expect(unwrapPowerShellCommand(String.raw`pwsh -Command .\scripts\build.ps1`)).toBe(
      String.raw`pwsh -Command .\scripts\build.ps1`
    )
  })
})

describe('nativeChatToolOutputText', () => {
  it('strips ANSI color and control escape sequences from tool output', () => {
    const raw =
      '\u001b[31mFAIL\u001b[39m \u001b[1msrc/app.test.ts\u001b[22m\n\u001b[32mPASS\u001b[39m'
    expect(nativeChatToolOutputText(raw)).toBe('FAIL src/app.test.ts\nPASS')
    expect(nativeChatToolOutputText('clean text without ansi')).toBe('clean text without ansi')
  })
})

it('names only a run that is one shell call', () => {
  const call = (name: string, input: unknown) => ({ type: 'tool-call' as const, name, input })
  const make = call('Bash', { command: 'cd /repo && make' })
  expect(nativeChatLoneRunCommand([make])?.text).toBe('make')
  expect(nativeChatLoneRunCommand([make, make])).toBeNull()
  expect(nativeChatLoneRunCommand([call('Read', { file_path: '/repo/a.ts' })])).toBeNull()
  expect(nativeChatLoneRunCommand([call('apply_patch', '*** Begin Patch')])).toBeNull()
})

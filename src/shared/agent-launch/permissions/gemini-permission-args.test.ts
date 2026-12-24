import { describe, expect, it } from 'vitest'
import {
  agentArgsSetPermission,
  agentPermissionArgsForLaunch,
  analyzeAgentChoiceWords,
  optionName,
  permissionOptionInventory
} from './agent-permission-args'

describe('Gemini permission arguments and --approval-mode tokenization', () => {
  it('includes --approval-mode, -y, and --yolo in carrier inventory and --approval-mode in value options', () => {
    const inventory = permissionOptionInventory('gemini')
    expect(inventory.carriers.has('--approval-mode')).toBe(true)
    expect(inventory.carriers.has('-y')).toBe(true)
    expect(inventory.carriers.has('--yolo')).toBe(true)
    expect(inventory.values.has('--approval-mode')).toBe(true)
  })

  it.each([
    ['--approval-mode', '--approval-mode'],
    ['--approval-mode=plan', '--approval-mode'],
    ['--approval-mode=auto', '--approval-mode'],
    ['--approval-mode=default', '--approval-mode'],
    ['--approval-mode=yolo', '--approval-mode']
  ])('extracts optionName %s -> %s', (flag, expected) => {
    expect(optionName('gemini', flag)).toBe(expected)
  })

  it('tokenizes separate --approval-mode <mode> into option and value roles', () => {
    const analyzed = analyzeAgentChoiceWords('gemini', ['--approval-mode', 'plan'])
    expect(analyzed.roles).toEqual(['option:--approval-mode', 'value:--approval-mode'])
    expect(analyzed.carrier).toBe(true)
    expect(analyzed.carrierIndices).toEqual([0])
  })

  it('tokenizes inline --approval-mode=<mode> as option without consuming next token', () => {
    const analyzed = analyzeAgentChoiceWords('gemini', ['--approval-mode=auto', '--model', 'pro'])
    expect(analyzed.roles).toEqual([
      'option:--approval-mode',
      'option:--model',
      'value:--model'
    ])
    expect(analyzed.carrier).toBe(true)
    expect(analyzed.carrierIndices).toEqual([0])
  })

  it('tokenizes --approval-mode after other flags without marking tokens uncertain', () => {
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

  it.each([
    ['--approval-mode plan', true],
    ['--approval-mode=auto', true],
    ['--approval-mode default', true],
    ['--approval-mode yolo', true],
    ['-y', true],
    ['--yolo', true],
    ['--model gemini-2.5-pro', false],
    ['--effort high', false],
    ['', false]
  ])('detects permission flag presence for %s -> %s', (args, expected) => {
    expect(agentArgsSetPermission('gemini', args)).toBe(expected)
  })

  it('injects --yolo for full-access permission when no permission carrier is present', () => {
    expect(agentPermissionArgsForLaunch('gemini', 'full-access', '--model gemini-2.5-pro')).toBe(
      '--yolo'
    )
  })

  it.each([
    ['--approval-mode plan'],
    ['--approval-mode=auto'],
    ['--approval-mode default'],
    ['-y'],
    ['--yolo']
  ])('suppresses permission argument injection when user arguments already pass %s', (userArgs) => {
    expect(agentPermissionArgsForLaunch('gemini', 'full-access', userArgs)).toBeNull()
  })

  it('returns empty string for own permission choice', () => {
    expect(agentPermissionArgsForLaunch('gemini', 'own', '--model gemini-2.5-pro')).toBe('')
  })
})

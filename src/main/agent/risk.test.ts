import { describe, expect, it } from 'vitest'
import { notForCommands, classify, grantKey, isReadOnlyCommand, type RiskContext } from './risk'

const ws = 'C:\\Users\\me\\Margin'
const ctx = (over: Partial<RiskContext> = {}): RiskContext => ({
  preset: 'balanced',
  workspace: ws,
  foregroundTitle: 'Notepad',
  focusedIsPassword: false,
  grants: new Set(),
  ...over
})
const risk = (tool: string, args: object, c: Partial<RiskContext> = {}) => classify({ tool, args }, ctx(c)).risk

describe('isReadOnlyCommand', () => {
  it.each([
    'Get-ChildItem C:\\Users',
    'Get-Process | Sort-Object CPU | Select-Object -First 5',
    'git status',
    'git log --oneline -5',
    'dir',
    'Test-Path C:\\x',
    'ipconfig'
  ])('allows %s', (cmd) => expect(isReadOnlyCommand(cmd)).toBe(true))

  it.each([
    'Remove-Item x',
    'Get-ChildItem; Remove-Item x',
    'Get-Content a > b',
    'Get-Content a >> b',
    'Get-Process | iex',
    'Get-Process | Invoke-Expression',
    'powershell -EncodedCommand AAAA',
    'Start-Process notepad',
    'echo $(Remove-Item x)',
    'git push',
    'Get-Credential',
    'Get-ChildItem && del x',
    'npm install',
    'Get-ChildItem\nRemove-Item x',
    'Set-Content a b'
  ])('rejects %s', (cmd) => expect(isReadOnlyCommand(cmd)).toBe(false))
})

describe('classify', () => {
  it('treats looking, reading and web research as safe', () => {
    for (const t of ['look', 'draw', 'point', 'list_dir', 'read_file', 'search_files', 'web_search', 'web_fetch', 'clipboard_read', 'load_skill', 'read_skill_file', 'wait_for_user']) {
      expect(risk(t, {})).toBe('safe')
    }
  })

  it('always asks before deleting or moving', () => {
    expect(risk('delete_path', { path: `${ws}\\a.txt` })).toBe('always')
    expect(risk('move_path', { from: `${ws}\\a`, to: `${ws}\\b` })).toBe('always')
    expect(risk('delete_path', { path: 'x' }, { preset: 'relaxed' })).toBe('always')
  })

  it('lets writes inside the workspace through, asks outside it (balanced)', () => {
    expect(risk('write_file', { path: `${ws}\\notes\\a.md` })).toBe('safe')
    expect(risk('write_file', { path: 'C:\\Users\\me\\Desktop\\a.md' })).toBe('ask')
  })

  it('does not treat a sibling folder with the workspace prefix as inside it', () => {
    expect(risk('write_file', { path: `${ws}Evil\\a.md` })).toBe('ask')
    expect(risk('write_file', { path: `${ws}\\..\\Desktop\\a.md` })).toBe('ask')
  })

  it('asks for non-read-only commands, not read-only ones (balanced)', () => {
    expect(risk('run_command', { command: 'Get-ChildItem' })).toBe('safe')
    expect(risk('run_command', { command: 'mkdir foo' })).toBe('ask')
  })

  it('chained or redirected commands ask', () => {
    expect(risk('run_command', { command: 'Get-ChildItem; Remove-Item x' })).not.toBe('safe')
    expect(risk('run_command', { command: 'Get-Content a > b' })).not.toBe('safe')
    expect(risk('run_command', { command: 'Get-Process | iex' })).not.toBe('safe')
  })

  it('always asks for installs, registry, power and credentials', () => {
    for (const command of [
      'winget install foo',
      'choco install bar',
      'msiexec /i x.msi',
      'npm i -g pkg',
      'npm install --global pkg',
      'pip install requests',
      'Install-Module X',
      'Uninstall-Package Y',
      'reg add HKCU\\Software\\X',
      'Set-ItemProperty -Path HKLM:\\Software\\X -Name a -Value 1',
      'shutdown /s',
      'Restart-Computer',
      'cmdkey /list'
    ]) {
      expect(risk('run_command', { command }, { preset: 'relaxed' }), command).toBe('always')
    }
  })

  it('always asks before typing into password fields or on payment pages', () => {
    expect(risk('type_text', { text: 'x', effect: 'input' }, { focusedIsPassword: true })).toBe('always')
    expect(risk('press_keys', { combo: 'enter', effect: 'input' }, { foregroundTitle: 'Checkout - Shop' })).toBe('always')
    expect(risk('mouse', { action: 'click', effect: 'navigate' }, { foregroundTitle: 'PayPal' })).toBe('always')
  })

  it('always asks for send and purchase effects', () => {
    expect(risk('mouse', { action: 'click', effect: 'send' }, { preset: 'relaxed' })).toBe('always')
    expect(risk('press_keys', { combo: 'enter', effect: 'purchase' }, { preset: 'relaxed' })).toBe('always')
  })

  it('asks for submit/confirm input under balanced, not plain navigation', () => {
    expect(risk('mouse', { action: 'click', effect: 'submit' })).toBe('ask')
    expect(risk('press_keys', { combo: 'enter', effect: 'confirm' })).toBe('ask')
    expect(risk('mouse', { action: 'click', effect: 'navigate' })).toBe('safe')
    expect(risk('type_text', { text: 'hi', effect: 'input' })).toBe('safe')
  })

  it('treats a missing or unknown effect as submit (asks)', () => {
    expect(risk('mouse', { action: 'click' })).toBe('ask')
    expect(risk('mouse', { action: 'click', effect: 'whatever' })).toBe('ask')
  })

  it('strict asks for every change', () => {
    expect(risk('write_file', { path: `${ws}\\a` }, { preset: 'strict' })).toBe('ask')
    expect(risk('run_command', { command: 'Get-ChildItem' }, { preset: 'strict' })).toBe('ask')
    expect(risk('mouse', { action: 'click', effect: 'navigate' }, { preset: 'strict' })).toBe('ask')
    expect(risk('type_text', { text: 'x', effect: 'input' }, { preset: 'strict' })).toBe('ask')
    expect(risk('open', { target: 'https://x.dev' }, { preset: 'strict' })).toBe('safe')
  })

  it('relaxed only asks for the always list', () => {
    expect(risk('write_file', { path: 'C:\\anywhere\\a' }, { preset: 'relaxed' })).toBe('safe')
    expect(risk('run_command', { command: 'mkdir foo' }, { preset: 'relaxed' })).toBe('safe')
    expect(risk('mouse', { action: 'click', effect: 'submit' }, { preset: 'relaxed' })).toBe('safe')
  })

  it('a grant downgrades ask to safe for that kind of action', () => {
    const call = { tool: 'write_file', args: { path: 'C:\\Users\\me\\Desktop\\a.md' } }
    const grants = new Set([grantKey(call)])
    expect(classify(call, ctx({ grants })).risk).toBe('safe')
    expect(classify({ tool: 'write_file', args: { path: 'C:\\Other\\b.md' } }, ctx({ grants })).risk).toBe('ask')
  })

  it('a grant never bypasses always', () => {
    const call = { tool: 'delete_path', args: { path: `${ws}\\a` } }
    expect(classify(call, ctx({ grants: new Set([grantKey(call)]) })).risk).toBe('always')
  })

  it('always asks before opening programs, scripts or installers', () => {
    for (const target of ['C:\\Users\\me\\Downloads\\setup.exe', 'run.bat', 'C:\\x\\script.ps1', 'pkg.msi', 'a.vbs', 'tweak.reg', 'thing.lnk', 'x.cmd', 'y.scr']) {
      expect(risk('open', { target }, { preset: 'relaxed' }), target).toBe('always')
    }
  })

  it('opens websites, documents, folders and apps by name without asking (balanced)', () => {
    for (const target of ['https://example.com', 'mailto:a@b.c', 'C:\\Users\\me\\Documents\\report.pdf', 'C:\\Users\\me\\Desktop', 'notepad', 'calc']) {
      expect(risk('open', { target }), target).toBe('safe')
    }
  })

  it('asks before opening an app by name under strict', () => {
    expect(risk('open', { target: 'notepad' }, { preset: 'strict' })).toBe('ask')
    expect(risk('open', { target: 'https://example.com' }, { preset: 'strict' })).toBe('safe')
  })

  it('gives a plain-words reason', () => {
    expect(classify({ tool: 'delete_path', args: { path: 'x' } }, ctx()).reason).toMatch(/delet/i)
  })
})

describe('buttons that say what they do', () => {
  const ctx = { preset: 'relaxed' as const, workspace: 'C:\\ws', foregroundTitle: 'Mail', focusedIsPassword: false, grants: new Set<string>() }
  const click = (over: object) => classify({ tool: 'mouse', args: { action: 'click', effect: 'navigate', ...over } }, ctx).risk
  it('always asks, whatever the AI says the click is for', () => {
    expect(click({ target: 'Send button' })).toBe('always')
    expect(click({ find: 'Buy now' })).toBe('always')
    expect(click({ target: 'Delete' })).toBe('always')
    expect(click({ on: 'e4', target: 'blue button', label: 'Pay $20' })).toBe('always')
    expect(click({ target: 'Post' })).toBe('always')
  })
  it('leaves ordinary ones alone', () => {
    expect(click({ target: 'Sent folder' })).toBe('safe')
    expect(click({ target: 'Postal code field' })).toBe('safe')
    expect(click({ target: 'Export' })).toBe('safe')
    expect(classify({ tool: 'mouse', args: { action: 'move', effect: 'navigate', target: 'Send' } }, ctx).risk).toBe('safe')
  })
  it('always asks before deleting for good with the keyboard', () => {
    expect(classify({ tool: 'press_keys', args: { combo: 'Shift+Delete', effect: 'navigate' } }, ctx).risk).toBe('always')
  })
})

it('formatting output is not formatting a disk', () => {
  const ctx = { preset: 'balanced' as const, workspace: 'C:\\ws', foregroundTitle: '', focusedIsPassword: false, grants: new Set<string>() }
  const risk = (command: string) => classify({ tool: 'run_command', args: { command } }, ctx).risk
  expect(risk('Get-Process | Format-Table -AutoSize')).toBe('safe')
  expect(risk('format D: /q')).toBe('always')
  expect(risk('cmd /c format.com D:')).toBe('always')
  expect(risk('Format-Volume -DriveLetter D')).toBe('always')
  expect(classify({ tool: 'switch_window', args: { title: 'Word' } }, ctx).risk).toBe('safe')
})

describe('what a voice must never be able to allow', () => {
  const ctx = (o: object = {}) => ({ preset: 'balanced' as const, workspace: 'C:\\ws', foregroundTitle: '', foregroundProcess: '', focusedIsPassword: false, grants: new Set<string>(), ...o })
  const risk = (tool: string, args: object, o: object = {}) => classify({ tool, args }, ctx(o)).risk
  it('typing into something called Send or Delete counts as clicking it', () => {
    expect(risk('type_text', { text: 'x', effect: 'input', on: 'e4', label: 'Send' })).toBe('always')
    expect(risk('type_text', { text: 'x', effect: 'input', find: 'Delete' })).toBe('always')
    expect(risk('type_text', { text: 'please send it', effect: 'input', target: 'Name field' })).toBe('safe')
  })
  it('the Delete key in File Explorer', () => {
    for (const combo of ['delete', 'Del', 'ctrl+d']) expect(risk('press_keys', { combo, effect: 'input' }, { foregroundProcess: 'explorer' })).toBe('always')
    expect(risk('press_keys', { combo: 'delete', effect: 'input' }, { foregroundProcess: 'WINWORD' })).toBe('safe')
  })
  it('confirming a delete or install dialog', () => {
    const del = { foregroundProcess: 'explorer', foregroundTitle: 'Delete File' }
    expect(risk('press_keys', { combo: 'enter', effect: 'navigate' }, del)).toBe('always')
    expect(risk('mouse', { action: 'click', effect: 'confirm', target: 'Yes' }, del)).toBe('always')
    expect(risk('mouse', { action: 'click', effect: 'navigate', target: 'Next' }, { foregroundProcess: 'setup', foregroundTitle: 'Foo Setup' })).toBe('always')
    expect(risk('mouse', { action: 'click', effect: 'navigate', target: 'Next' }, { foregroundProcess: 'chrome', foregroundTitle: 'How to install Python - Google Chrome' })).toBe('safe')
  })
})

it('the Comment button on a website publishes; a comment field, or the same word elsewhere, does not', () => {
  const on = (target: string, foregroundProcess = 'brave') => classify({ tool: 'mouse', args: { action: 'click', target, effect: 'navigate' } }, { preset: 'balanced', workspace: 'C:\\w', foregroundTitle: 'x', foregroundProcess, focusedIsPassword: false, grants: new Set() }).risk
  expect(on('Comment')).toBe('always')
  expect(on('comment button')).toBe('always')
  expect(on('Add a comment field')).toBe('safe')
  expect(on('1,204 Comments')).toBe('safe')
  expect(on('Comment', 'WINWORD')).toBe('safe')
})

it('a command line is not for apps, windows and web pages', () => {
  for (const c of ['Start-Process brave https://discord.com', 'Get-Process brave | Select MainWindowTitle', 'Start-Process "https://x.com"', '(New-Object -ComObject wscript.shell).SendKeys("^w")', 'start chrome', 'Stop-Process -Name Discord']) expect(notForCommands(c)).toBe(true)
  for (const c of ['New-Item -ItemType Directory C:/x', 'Get-ChildItem ~/Downloads', "Set-ItemProperty -Path HKCU:\\Software -Name AppsUseLightTheme -Value 0", 'git status']) expect(notForCommands(c)).toBe(false)
})

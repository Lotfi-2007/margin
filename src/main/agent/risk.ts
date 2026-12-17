import { win32 } from 'path'
import type { ApprovalPreset } from '@shared/settings'

export type Risk = 'safe' | 'ask' | 'always'

export interface RiskContext {
  preset: ApprovalPreset
  workspace: string
  foregroundTitle: string
  foregroundProcess?: string
  focusedIsPassword: boolean
  /** "Always allow this kind of action for this task" grants, keyed by grantKey(). */
  grants: Set<string>
}

export interface ToolCallLike {
  tool: string
  args: any
}

const SAFE_TOOLS = new Set([
  'look', 'switch_window', 'window', 'tab', 'draw', 'point', 'list_dir', 'read_file', 'search_files', 'web_search', 'web_fetch',
  'clipboard_read', 'clipboard_write', 'load_skill', 'read_skill_file', 'wait_for_user',
  'calendar_add', 'calendar_list', 'now_playing', 'media_control'
])
/** Tools that write a file at `path`: the same rules as write_file apply. */
const FILE_WRITERS = new Set(['write_file', 'make_pdf'])
const RUNNABLE = /\.(exe|com|bat|cmd|ps1|psm1|vbs|vbe|js|jse|wsf|wsh|msi|msix|appx|scr|pif|lnk|reg|jar|hta|cpl)$/i
const URL_SCHEME = /^(https?:|mailto:|ms-settings:)/i
const INPUT_TOOLS = new Set(['mouse', 'type_text', 'press_keys'])
const PAYMENT_TITLE = /bank|checkout|payment|paypal|stripe|billing/i
/** What a button says it does outweighs what the AI says the click is for. */
const TELLING: [RegExp, string][] = [
  [/\b(send|post|publish|tweet|submit payment)\b/i, 'Sending a message or post'],
  [/\b(buy|pay|purchase|place (the |your )?order|order now|checkout|check out|subscribe)\b/i, 'Buying or paying for something'],
  [/\b(delete|erase|uninstall|format|empty (the )?recycle bin)\b/i, 'Deleting something']
]
/** On a website this button publishes what was typed. */
const PUBLISHES = /(^|\| )comment( button)?($| \|)/i
export const BROWSERS = /^(chrome|msedge|firefox|brave|opera|vivaldi|arc)$/i
/** A dialog in front that deletes or installs: confirming it is the sensitive step, whatever the button is called. */
function riskyDialog(ctx: RiskContext): string | null {
  const proc = ctx.foregroundProcess ?? ''
  if (BROWSERS.test(proc)) return null
  if (/^explorer$/i.test(proc) && /\b(delete|remove)\b/i.test(ctx.foregroundTitle)) return 'Deleting files'
  if (/\b(setup|installer|install|uninstall(er)?)\b/i.test(ctx.foregroundTitle) || /^(setup|msiexec)$/i.test(proc)) return 'Installing or removing software'
  return null
}
const CONFIRM_KEYS = /^(enter|return|space|y|alt\+y)$/i
const SAFE_EFFECTS = new Set(['navigate', 'input'])

const ALWAYS_COMMANDS: [RegExp, string][] = [
  [/\b(winget|choco|scoop|msiexec)\b/i, 'installs or removes software'],
  [/\bnpm\s+(i|install|add)\b.*(\s-g\b|--global\b)/i, 'installs software globally'],
  [/\bpip3?\s+install\b/i, 'installs software'],
  [/\b(install|uninstall)-[a-z]+/i, 'installs or removes software'],
  [/\breg(\.exe)?\s+(add|delete|import|copy|load|restore)\b/i, 'changes the Windows registry'],
  [/\bHK(LM|CU|CR|U|CC):/i, 'changes the Windows registry'],
  [/\bset-itemproperty\b/i, 'changes system or registry settings'],
  [/\b(shutdown|restart-computer|stop-computer|logoff)\b/i, 'shuts down or restarts the PC'],
  [/\b(cmdkey|get-credential)\b|password/i, 'touches saved credentials or passwords'],
  [/(?<![\w-])format(\.com)?\s+[a-z]:|\bformat-volume\b|\b(diskpart|bcdedit|cipher\s+\/w)\b/i, 'changes disks or boot settings'],
  [/\b(remove-item|del|erase|rmdir|rd)\b|\brm\s/i, 'deletes files']
]

const READ_ONLY_WORDS = new Set([
  'select-string', 'test-path', 'resolve-path', 'measure-object', 'sort-object', 'where-object',
  'select-object', 'dir', 'ls', 'type', 'cat', 'echo', 'whoami', 'hostname', 'ipconfig', 'systeminfo',
  'tasklist', 'where', 'pwd'
])
const VERSION_FLAGS = new Set(['-v', '--version', '-V', 'version'])
const GIT_READ = new Set(['status', 'log', 'diff', 'show'])
const GIT_BRANCH_FLAGS = new Set(['-a', '-v', '-vv', '-r', '--list', '--all'])

/** True only for commands made entirely of known read-only pieces. */
export function isReadOnlyCommand(cmd: string): boolean {
  if (/[>`]|\$\(|\biex\b|invoke-expression|invoke-command|-encodedcommand|-enc\b|start-process|\bstart\s/i.test(cmd)) return false
  const segments = cmd.split(/\r?\n|;|&&|\|\||\|/).map((s) => s.trim()).filter(Boolean)
  if (segments.length === 0) return false
  return segments.every((seg) => {
    const words = seg.split(/\s+/)
    const first = words[0].toLowerCase()
    if (first === 'get-credential') return false
    if (/^get-[a-z]+$/.test(first) || /^format-[a-z]+$/.test(first)) return true
    if (READ_ONLY_WORDS.has(first)) return true
    if (first === 'git') {
      const sub = words[1]?.toLowerCase()
      if (sub && GIT_READ.has(sub)) return true
      return sub === 'branch' && words.slice(2).every((w) => GIT_BRANCH_FLAGS.has(w))
    }
    if (['node', 'npm', 'python', 'py', 'git', 'dotnet'].includes(first)) {
      return words.length === 2 && VERSION_FLAGS.has(words[1])
    }
    return false
  })
}

function insideWorkspace(path: unknown, workspace: string): boolean {
  if (typeof path !== 'string' || !path) return false
  const p = win32.resolve(workspace, path).toLowerCase()
  const ws = win32.resolve(workspace).toLowerCase()
  return p === ws || p.startsWith(ws + '\\')
}

/** Key for "always allow this kind of action for this task". */
export function grantKey(call: ToolCallLike): string {
  const a = call.args ?? {}
  switch (call.tool) {
    case 'write_file':
    case 'make_pdf':
      return `write_file:${typeof a.path === 'string' ? win32.dirname(win32.resolve(a.path)).toLowerCase() : ''}`
    case 'run_command':
      return `run_command:${String(a.command ?? '').trim().split(/\s+/)[0]?.toLowerCase() ?? ''}`
    case 'mouse':
    case 'type_text':
    case 'press_keys':
      return `${call.tool}:${a.effect ?? 'submit'}`
    default:
      return call.tool
  }
}

/** Commands that start, find or drive apps, windows and web pages. A live task has better tools for that, and these only get in its way. */
export function notForCommands(command: string): boolean {
  return /\b(start-process|stop-process|get-process|taskkill|tasklist|sendkeys|mainwindow\w*|user32|uiautomation\w*|appactivate|invoke-item|explorer(\.exe)?|start\s+(chrome|brave|msedge|firefox|https?:))\b|https?:\/\//i.test(command) && !/\b(invoke-webrequest|curl|iwr|git|npm|pip)\b/i.test(command)
}

/** Decides whether an agent action may run, needs approval, or always needs approval. */
export function classify(call: ToolCallLike, ctx: RiskContext): { risk: Risk; reason: string } {
  const a = call.args ?? {}
  const always = (reason: string) => ({ risk: 'always' as const, reason })

  // Always-sensitive, regardless of preset or grants.
  if (call.tool === 'delete_path') return always('Deleting files')
  if (call.tool === 'move_path') return always('Moving or renaming files')
  if (call.tool === 'run_command') {
    const cmd = String(a.command ?? '')
    for (const [re, why] of ALWAYS_COMMANDS) if (re.test(cmd)) return always(`This command ${why}`)
  }
  if (INPUT_TOOLS.has(call.tool)) {
    if (ctx.focusedIsPassword && call.tool !== 'mouse') return always('Typing into a password field')
    if (PAYMENT_TITLE.test(ctx.foregroundTitle)) return always('Acting on a banking or payment page')
    if (a.effect === 'send') return always('Sending a message or post')
    if (a.effect === 'purchase') return always('Buying or paying for something')
    const clicks = call.tool === 'mouse' && (a.action === 'click' || a.action === 'double')
    const dialog = clicks || (call.tool === 'press_keys' && CONFIRM_KEYS.test(String(a.combo ?? '').replace(/\s/g, ''))) ? riskyDialog(ctx) : null
    if (dialog) return always(dialog)
    if (call.tool === 'press_keys' && /^explorer$/i.test(ctx.foregroundProcess ?? '') && /^(del|delete|ctrl\+d)$/i.test(String(a.combo ?? '').replace(/\s/g, ''))) return always('Deleting files')
    // Typing into something clicks it first.
    if (clicks || (call.tool === 'type_text' && (a.on || a.find || a.label))) {
      const says = [a.target, a.find, a.label].filter((t) => typeof t === 'string').join(' | ')
      if (PUBLISHES.test(says) && BROWSERS.test(ctx.foregroundProcess ?? '')) return always('Publishing a comment')
      for (const [re, why] of TELLING) if (re.test(says)) return always(why)
    }
    if (call.tool === 'press_keys' && /shift\s*\+\s*del/i.test(String(a.combo ?? ''))) return always('Deleting files for good')
  }

  if (call.tool === 'calendar_remove') {
    if (ctx.preset !== 'relaxed' && !ctx.grants.has(grantKey(call))) return { risk: 'ask', reason: 'Removing an event from your calendar' }
    return { risk: 'safe', reason: '' }
  }

  if (call.tool === 'open') {
    const target = String(a.target ?? '').trim()
    if (URL_SCHEME.test(target)) return { risk: 'safe', reason: '' }
    if (RUNNABLE.test(target)) return always('Running a program, script or installer')
    const bareAppName = !/[\\/:.]/.test(target)
    if (bareAppName && ctx.preset === 'strict' && !ctx.grants.has(grantKey(call))) return { risk: 'ask', reason: 'Starting an app' }
    return { risk: 'safe', reason: '' }
  }

  if (SAFE_TOOLS.has(call.tool)) return { risk: 'safe', reason: '' }

  let result: { risk: Risk; reason: string } = { risk: 'safe', reason: '' }
  if (ctx.preset === 'strict') {
    if (FILE_WRITERS.has(call.tool)) result = { risk: 'ask', reason: 'Writing a file' }
    else if (call.tool === 'run_command') result = { risk: 'ask', reason: 'Running a command' }
    else if (INPUT_TOOLS.has(call.tool)) result = { risk: 'ask', reason: 'Using your mouse or keyboard' }
    else result = { risk: 'ask', reason: 'Changing something' }
  } else if (ctx.preset === 'balanced') {
    if (FILE_WRITERS.has(call.tool) && !insideWorkspace(a.path, ctx.workspace)) {
      result = { risk: 'ask', reason: 'Writing a file outside the Margin folder' }
    } else if (call.tool === 'run_command' && !isReadOnlyCommand(String(a.command ?? ''))) {
      result = { risk: 'ask', reason: 'Running a command that can change things' }
    } else if (INPUT_TOOLS.has(call.tool) && !SAFE_EFFECTS.has(a.effect)) {
      result = { risk: 'ask', reason: 'Submitting or confirming something' }
    } else if (!FILE_WRITERS.has(call.tool) && call.tool !== 'run_command' && !INPUT_TOOLS.has(call.tool)) {
      result = { risk: 'ask', reason: 'Unrecognized action' }
    }
  } else if (!FILE_WRITERS.has(call.tool) && call.tool !== 'run_command' && !INPUT_TOOLS.has(call.tool)) {
    result = { risk: 'ask', reason: 'Unrecognized action' }
  }

  if (result.risk === 'ask' && ctx.grants.has(grantKey(call))) return { risk: 'safe', reason: '' }
  return result
}

/** Fast, local routing hints, checked before any model call. */

const LEAD = /^\s*(hey\s+)?(margin[,:\s]+)?((please|pls|can you|could you|would you|will you|i want you to|i need you to|go ahead and|now)[,\s]+)*/i

const DO_VERBS = new RegExp(
  '^(' +
    [
      'type', 'write\\s.+\\s(in|into|on)\\s', 'write\\s(an?|the)\\s(email|message|reply|note|file)', 'click', 'double[- ]?click',
      'right[- ]?click', 'press', 'hit\\s(enter|the)', 'open', 'launch', 'start\\s(the\\s)?(app|program)', 'close', 'go to',
      'navigate', 'visit', 'search\\s(for\\s)?.+\\s(on|in)\\s', 'google', 'fill\\s(in|out)?', 'install', 'uninstall',
      'download', 'upload', 'create\\s(me\\s)?(an?\\s|new\\s|the\\s)?(file|folder|document|doc|spreadsheet|presentation|note|account|project|repo|event|reminder|pdf|report)',
      'make\\s(me\\s)?(an?\\s|new\\s)?(file|folder|document|spreadsheet|note|pdf|report)', 'generate\\s(me\\s)?(an?\\s)?(pdf|report|document)', 'export', 'remind me',
      'schedule', 'add\\s.+\\sto\\s(my\\s|the\\s)?calendar', 'skip', 'next\\s(song|track)', 'previous\\s(song|track)', 'delete', 'remove', 'rename', 'move\\s(the\\s|my\\s|this\\s|all\\s)?(file|folder|files|window)',
      'copy', 'paste', 'send', 'reply', 'email', 'book', 'order', 'buy', 'play', 'pause', 'mute', 'unmute', 'scroll', 'drag',
      'set up', 'setup', 'turn (on|off)', 'enable', 'disable', 'organi[sz]e', 'save', 'print', 'log ?in', 'sign ?in', 'run',
      'select all', 'minimi[sz]e', 'maximi[sz]e', 'zoom (in|out)', 'refresh', 'reload', 'switch to', 'find (the |my )?(file|folder)'
    ].join('|') +
    ')\\b',
  'i'
)

/** "Use your cursor and keyboard": the user explicitly wants Margin to drive the PC. */
const DRIVE = /\b(use|using|with|take control of|control)\s+(your|the|my)\s+(own\s+)?(mouse|cursor|keyboard)\b/i
/** "...as a PDF", "turn this into a pdf": a document to write is work for an agent, wherever the words fall. */
const PDF = /\b(as|into|to|in)\s+(an?\s+)?pdf\b|\bpdf\s+(file|document|report|of|about|for|on)\b/i
const PDF_MAKE = /\b(make|create|generate|write|export|save|turn|convert|build|produce|prepare|draft|give me)\b[^.?!]*\bpdfs?\b/i
/** Pointing stays with the drawer: it is answered by marks on the screen, not by an agent. */
const POINTING = /^(circle|highlight|underline|point( at| to)?|show me|where('s| is| are)?|mark)\b/i

/** True when the request asks Margin to DO something on the PC or online (hand it to an agent). */
export function looksLikeAgentCommand(text: string): boolean {
  if (/^\s*(margin[,\s]+)?do\s*[:,]/i.test(text) || /^\s*margin,?\s+do\s/i.test(text)) return true
  const rest = text.replace(LEAD, '').trim()
  if (POINTING.test(rest)) return false
  if (DRIVE.test(text) || PDF.test(text) || PDF_MAKE.test(text)) return true
  return DO_VERBS.test(rest)
}

const SCREEN_WORDS = new RegExp(
  '\\b(' +
    [
      'this', 'that', 'these', 'those', 'here', 'screen', 'page', 'window', 'tab', 'site', 'website', 'article', 'document',
      'doc', 'email', 'message', 'code', 'error', 'warning', 'button', 'menu', 'icon', 'link', 'field', 'chart', 'graph',
      'table', 'image', 'picture', 'photo', 'video', 'paragraph', 'sentence', 'selected', 'highlighted', 'circle', 'highlight',
      'point', 'underline', 'show me', 'where', 'which one', 'on my', 'in my', 'above', 'below', 'see', 'looking at', 'open',
      'app', 'file', 'folder', 'formula', 'equation', 'diagram', 'slide', 'step', 'setting', 'settings', 'option'
    ].join('|') +
    ')\\b',
  'i'
)

/**
 * True when the question is (probably) about what's on the screen. When it isn't, e.g. "draw a car", the drawer
 * gets no screen context at all, so it can't end up sketching whatever happens to be open.
 */
export function refersToScreen(text: string): boolean {
  return SCREEN_WORDS.test(text)
}

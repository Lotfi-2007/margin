import { describe, expect, it } from 'vitest'
import { agentCalls, browserReflex, openReflex, parts, reflex, steps, unfinished } from './act'

describe('reflex', () => {
  it.each([
    ['maximize the window.', { tool: 'window', args: { action: 'maximize' } }],
    ['Yo. Maximize it for me.', { tool: 'window', args: { action: 'maximize' } }],
    ['Maximize the BRAVE window.', { tool: 'window', args: { action: 'maximize', name: 'BRAVE' } }],
    ['um, can you please minimise this window', { tool: 'window', args: { action: 'minimize' } }],
    ['minimize spotify please', { tool: 'window', args: { action: 'minimize', name: 'spotify' } }],
    ['scroll down', { tool: 'scroll', args: { dy: 5 } }],
    ['scroll up a bit', { tool: 'scroll', args: { dy: -3 } }],
    ['scroll down a lot', { tool: 'scroll', args: { dy: 12 } }],
    ['pause the video', { tool: 'media', args: { action: 'pause' } }],
    ['next song', { tool: 'media', args: { action: 'next' } }]
  ])('"%s" needs no AI', (text, want) => expect(reflex(text)).toEqual(want))

  it.each([
    'maximize the window and open youtube', 'how do I maximize the window', 'maximize my profits', 'scroll down to the comments', 'scroll down until you see the price',
    'minimize the number of words', 'play some lofi', 'what does pause mean', 'pause', 'open brave', "don't maximize it", 'maximize the profit of this company for me'
  ])('"%s" is left to the AI', (text) => expect(reflex(text)).toBeNull())
})

describe('in a browser', () => {
  it.each([
    ['go back', 'alt+left'], ['Go back to the last page.', 'alt+left'], ['can you close this tab please', 'ctrl+w'], ['open a new tab', 'ctrl+t'], ['refresh the page', 'f5'], ['next tab', 'ctrl+tab'], ['reopen the tab', 'ctrl+shift+t']
  ])('"%s" is %s', (text, combo) => expect(browserReflex(text)).toEqual({ tool: 'keys', args: { combo, effect: 'navigate' } }))
  it.each(['go back to the part about ads', 'close all tabs', 'close the window', 'open a new tab and search for cats', 'go back to sleep', 'should I close this tab'])('"%s" is left to the AI', (text) => expect(browserReflex(text)).toBeNull())
})

it.each([
  ['drop a like', 1], ['go to the comments and write nice video but do not publish it', 2], ['click the search box, type cats and press enter', 3], ['scroll down and then click the first one', 2],
  ['close this page and go to youtube', 2], ['remove the Google, the new tab, remove them, and go to GitHub.', 3],
  ['type salt and pepper', 1], ['like this video and tell me what it is about', 1], ['No. Hey. go to the comments and put... this is really eye opening', 2], ['click on the play and pause button', 1]
])('"%s" asks for %i things', (text, n) => expect(parts(text)).toBe(n))

describe('steps', () => {
  const els = [{ id: 1, x: 100, y: 4 }, { id: 2, x: 300, y: 4 }, { id: 3, x: 200, y: 4 }]
  const close = (on: string) => ({ tool: 'click', args: { on, target: `Close button of tab ${on}`, effect: 'navigate' } })
  const order = (a: Parameters<typeof steps>[0]) => steps(a, els)?.map((c) => c.args.on ?? c.args.target)
  it('closes from right to left, so nothing slides away under the next click', () => {
    expect(order([close('e1'), close('e2'), close('e3')])).toEqual(['e2', 'e3', 'e1'])
    expect(order([close('e1'), close('e2'), { tool: 'open', args: { target: 'https://a.b' } }])).toEqual(['e2', 'e1', 'https://a.b'])
  })
  it('closes tabs stacked down the side from the bottom up', () => {
    const side = [{ id: 1, x: 5, y: 74 }, { id: 2, x: 5, y: 119 }]
    expect(steps([close('e1'), close('e2')], side)?.map((c) => c.args.on)).toEqual(['e2', 'e1'])
  })
  it('keeps every other order as it was said', () => {
    const c = (on: string) => ({ tool: 'click', args: { on, target: 'Next' } })
    expect(order([c('e1'), c('e2')])).toEqual(['e1', 'e2'])
  })
  it('is null when one of them says too little', () => expect(steps([close('e1'), { tool: 'click', args: { target: 'x' } }], els)).toBeNull())
})

describe('unfinished', () => {
  const keys = (combo: string) => ({ tool: 'keys', args: { combo } })
  const click = { tool: 'click', args: { on: 'e1' } }
  const open = (target: string) => ({ tool: 'open', args: { target } })
  it.each([
    ['Let\'s see. Go into YouTube. New page.', [keys('ctrl+t')], true],
    ['remove the Google, the new tab, remove them, and go to GitHub.', [click, click], true],
    ['Remove both the new tabs.', [click], true],
    ['Remove both the new tabs.', [click, click], true],
    ['close this page and go to youtube', [keys('ctrl+w')], true],
    ['close this page and go to youtube', [open('https://www.youtube.com')], true],
    ['open notepad and write a list', [open('Notepad')], true],
    ['turn on dark mode', [open('ms-settings:colors')], true],
    ['close this page and go to youtube', [keys('ctrl+w'), open('https://www.youtube.com')], false],
    ['Go into my profile.', [click], false],
    ['Go to the top of the page.', [keys('ctrl+home')], false],
    ['open a new tab', [keys('ctrl+t')], false],
    ['react to Yacine message last Yacine message with a crying emoji', [{ tool: 'click', args: { x: 6, y: 8, target: 'Yacine\'s last message "see you"', kind: 'right' } }], true],
    ['right click his message', [{ tool: 'click', args: { x: 6, y: 8, target: 'his message', kind: 'right' } }], false],
    ['Right click the message and then click the crying emoji.', [{ tool: 'click', args: { x: 6, y: 8, target: 'message', kind: 'right' } }], true],
    ['react to it. You didn\'t react to it.', [keys('escape')], true],
    ['press escape', [keys('escape')], false],
    ['Go to Yasin Yasin.', [{ tool: 'click', args: { on: 'e15', target: 'Search field' } }], true],
    ['click on the search bar', [{ tool: 'click', args: { on: 'e15', target: 'Search field' } }], false],
    ['Now go to Adan.', [{ tool: 'click', args: { on: 'e67', target: 'Adan direct message' } }], false],
    ['click on my notifications', [{ tool: 'click', args: { on: 'e89', target: 'Notifications bell' } }], false],
    ['Click on that comment to see it. If I see you, I would be nice. Click on that comment.', [{ tool: 'click', args: { on: 'e93', target: 'Notification: comment' } }], false],
    ['Can you please drop a like for this video?', [{ tool: 'click', args: { on: 'e8', target: 'like button' } }], false],
    ['close one of the two discord tabs', [{ tool: 'tab', args: { action: 'close', name: 'Discord' } }], false],
    ['remove both the new tabs', [{ tool: 'tab', args: { action: 'close', name: 'New Tab', all: true } }], false],
    ['Alright. Open Brave and go to Discord.', [open('https://discord.com/app')], false],
    ['Now, um, go in... go to Ahem.', [{ tool: 'click', args: { on: 'e94', target: 'Aheme Salim direct message' } }], false],
    ['drop a like', [click], false],
    ['go back', [keys('alt+left')], false],
    ['open the settings', [open('ms-settings:')], false],
    ['scroll down', [{ tool: 'scroll', args: { dy: 5 } }], false]
  ])('"%s"', (said, actions, want) => expect(unfinished(said, actions)).toBe(want))
})

describe('openReflex', () => {
  it.each([
    ['Hey. So open brave.', 'brave'], ['go to YouTube', 'https://www.youtube.com'], ['open gmail please', 'https://mail.google.com'], ['can you open visual studio code', 'visual studio code'], ['launch the spotify app', 'spotify'], ['go to github.com', 'github.com'], ['go into YouTube', 'https://www.youtube.com'], ['Alright. Open Brave and go to Discord.', 'https://discord.com/app'], ['open brave and go to youtube', 'https://www.youtube.com']
  ])('"%s" opens %s', (text, want) => expect(openReflex(text)).toBe(want))
  it.each(['open the first video', 'open brave and go to the last page', 'go to the comments', 'go to sleep', 'open it', 'open a new brave window', 'open this in chrome', 'how do I open brave'])('"%s" is left to the AI', (text) => expect(openReflex(text)).toBeNull())
})

describe('agentCalls', () => {
  it('turns what the live AI does itself into the agent\'s own tools, so the same safety rules apply', () => {
    expect(agentCalls({ tool: 'click', args: { on: 'e8', target: 'like', effect: 'navigate' } })).toEqual([{ name: 'mouse', args: { action: 'click', on: 'e8', target: 'like', effect: 'navigate' } }])
    expect(agentCalls({ tool: 'click', args: { kind: 'double', x: 5, y: 6 } })[0].args).toMatchObject({ action: 'double', x: 5, y: 6, effect: 'submit' })
    expect(agentCalls({ tool: 'scroll', args: { dy: 5 } })).toEqual([{ name: 'mouse', args: { action: 'scroll', dy: 5, x: 500, y: 500, effect: 'navigate' } }])
    expect(agentCalls({ tool: 'keys', args: { combo: 'ctrl+t', effect: 'navigate' } })).toEqual([{ name: 'press_keys', args: { combo: 'ctrl+t', effect: 'navigate' } }])
    expect(agentCalls({ tool: 'window', args: { action: 'maximize', name: 'brave' } })).toEqual([{ name: 'window', args: { action: 'maximize', title: 'brave' } }])
    expect(agentCalls({ tool: 'media', args: { action: 'pause' } })).toEqual([{ name: 'media_control', args: { action: 'pause' } }])
  })

  it('says in plain words what Enter will send', () => {
    expect(agentCalls({ tool: 'type', args: { text: 'see you', on: 'e4', target: 'Message @Adan', enter: true, effect: 'send' } })[1].args).toEqual({ combo: 'enter', effect: 'send', target: 'Message @Adan', text: 'see you' })
  })

  it('closes and shows tabs by name', () => {
    expect(agentCalls({ tool: 'tab', args: { action: 'close', name: 'New Tab', all: true } })).toEqual([{ name: 'tab', args: { action: 'close', title: 'New Tab', all: true } }])
    expect(agentCalls({ tool: 'tab', args: { action: 'close' } })).toEqual([])
  })

  it('opens things in their turn', () => expect(agentCalls({ tool: 'open', args: { target: 'https://a.b', new_window: true } })).toEqual([{ name: 'open', args: { target: 'https://a.b', new_window: true } }]))

  it('types, and presses Enter with the honest effect', () => {
    expect(agentCalls({ tool: 'type', args: { text: 'hi', on: 'e2', enter: true, effect: 'send' } })).toEqual([
      { name: 'type_text', args: { text: 'hi', on: 'e2', effect: 'input' } },
      { name: 'press_keys', args: { combo: 'enter', effect: 'send', text: 'hi' } }
    ])
    expect(agentCalls({ tool: 'type', args: { text: 'hi', enter: true } })[1].args.effect).toBe('submit')
    expect(agentCalls({ tool: 'type', args: { text: 'hi' } })).toHaveLength(1)
  })

  it('ignores what is missing its point', () => {
    for (const a of [{ tool: 'click', args: {} }, { tool: 'type', args: {} }, { tool: 'keys', args: {} }, { tool: 'window', args: { action: 'explode' } }, { tool: 'media', args: {} }, { tool: 'scroll', args: {} }, { tool: 'mark', args: { line: 'x' } }]) expect(agentCalls(a)).toEqual([])
  })
})

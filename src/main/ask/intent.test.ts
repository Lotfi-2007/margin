import { describe, expect, it } from 'vitest'
import { looksLikeAgentCommand, refersToScreen } from './intent'

describe('looksLikeAgentCommand', () => {
  it.each([
    'type hello world in the search bar using your cursor and keyboard',
    'Type "best pizza" into the search box',
    'can you click the login button',
    'please open notepad',
    'Margin, go to youtube.com',
    'search for cheap flights on google',
    'use your keyboard to fill in the form',
    'write hello in notepad',
    'create a folder called invoices on my desktop',
    'rename these files',
    'do: clean my downloads',
    'press enter',
    'scroll down',
    'make me a one-page PDF summarizing how bicycle gears work',
    'can you put my notes into a pdf',
    'export this as a PDF',
    'remind me about the dentist on Friday at 3',
    'add my exam to my calendar',
    'skip this song',
    'next track'
  ])('hands "%s" to an agent', (q) => {
    expect(looksLikeAgentCommand(q)).toBe(true)
  })

  it.each([
    'draw a car',
    'make a 3d car',
    'how does a car engine work',
    'circle the submit button',
    'where is the export option',
    'show me the settings menu',
    'explain this code',
    'what is the capital of France',
    'create a diagram of the water cycle',
    'why is the sky blue'
  ])('answers "%s" with a sketch and explanation', (q) => {
    expect(looksLikeAgentCommand(q)).toBe(false)
  })
})

describe('refersToScreen', () => {
  it.each(['draw a car', 'make a 3d car', 'how does a jet engine work', 'what is photosynthesis', 'draw the solar system'])(
    '"%s" is not about the screen',
    (q) => expect(refersToScreen(q)).toBe(false)
  )

  it.each(['explain this', 'what does this error mean', 'circle the submit button', 'summarize the article', 'where is the save button', 'what am I looking at'])(
    '"%s" is about the screen',
    (q) => expect(refersToScreen(q)).toBe(true)
  )
})

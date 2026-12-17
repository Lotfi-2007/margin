import { expect, it, vi } from 'vitest'
vi.mock('electron', () => ({ app: {} }))
import { isAppName, pickApp, spokenTarget } from './apps'

const list = ['Google Chrome', 'Chrome Remote Desktop', 'Word', 'WordPad', 'Visual Studio Code', 'Visual Studio 2022', 'Uninstall Spotify', 'Spotify', 'Éditeur'].map((name) => ({ name }))
it.each([
  ['chrome', 'Google Chrome'],
  ['Google Chrome', 'Google Chrome'],
  ['the word app', 'Word'],
  ['visual studio code', 'Visual Studio Code'],
  ['spotify', 'Spotify'],
  ['editeur', 'Éditeur'],
  ['photoshop', undefined]
])('"%s" opens %s', (want, got) => expect(pickApp(list, want)?.name).toBe(got))

it.each([
  ['Downloads', 'P:downloads'],
  ['my downloads folder', 'P:downloads'],
  ['youtube.com', 'https://youtube.com'],
  ['docs.google.com/document', 'https://docs.google.com/document'],
  ['https://a.b/c', 'https://a.b/c'],
  ['settings', 'ms-settings:'],
  ['notes.txt', 'notes.txt'],
  ['C:\\Users', 'C:\\Users'],
  ['notepad', 'notepad']
])('"%s" means %s', (t, want) => expect(spokenTarget(t, (n) => `P:${n}`)).toBe(want))

it.each([['chrome', true], ['Google Chrome', true], ['word', true], ['visual studio code', true], ['google', false], ['visual', false], ['insert', false], ['', false]])('"%s" names an installed app: %s', (n, want) => expect(isAppName(list, n)).toBe(want))

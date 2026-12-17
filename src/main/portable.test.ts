import { describe, expect, it } from 'vitest'
import { portableDataDir, loginItemPath } from './portable'

describe('portable build', () => {
  it('keeps data next to the portable exe', () => {
    expect(portableDataDir({ PORTABLE_EXECUTABLE_DIR: 'D:\\Tools\\Margin' })).toBe('D:\\Tools\\Margin\\Margin Data')
  })

  it('uses the normal profile folder for the installed build', () => {
    expect(portableDataDir({})).toBeNull()
  })

  it('starts the portable exe itself with Windows, not its temporary unpacked copy', () => {
    expect(loginItemPath({ PORTABLE_EXECUTABLE_FILE: 'D:\\Tools\\Margin\\Margin-Portable-0.1.0.exe' }, 'C:\\Temp\\x\\Margin.exe')).toBe(
      'D:\\Tools\\Margin\\Margin-Portable-0.1.0.exe'
    )
    expect(loginItemPath({}, 'C:\\Program Files\\Margin\\Margin.exe')).toBe('C:\\Program Files\\Margin\\Margin.exe')
  })
})

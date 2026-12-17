import { describe, expect, it } from 'vitest'
import { checkForUpdate, isNewer, RELEASES_URL } from './updates'

describe('isNewer', () => {
  it('compares semantic versions, ignoring a leading v', () => {
    expect(isNewer('v0.2.0', '0.1.0')).toBe(true)
    expect(isNewer('0.1.10', '0.1.9')).toBe(true)
    expect(isNewer('1.0.0', '0.9.9')).toBe(true)
    expect(isNewer('0.1.0', '0.1.0')).toBe(false)
    expect(isNewer('0.1.0', '0.2.0')).toBe(false)
  })

  it('treats a pre-release as older than the final version', () => {
    expect(isNewer('0.2.0-beta.1', '0.1.0')).toBe(true)
    expect(isNewer('0.2.0-beta.1', '0.2.0')).toBe(false)
    expect(isNewer('0.2.0', '0.2.0-beta.1')).toBe(true)
  })

  it('never claims garbage is newer', () => {
    expect(isNewer('latest', '0.1.0')).toBe(false)
  })
})

function fakeFetch(status: number, body: unknown, seen?: { url?: string; headers?: Record<string, string> }) {
  return (async (url: string, init?: RequestInit) => {
    if (seen) {
      seen.url = url
      seen.headers = init?.headers as Record<string, string>
    }
    return new Response(JSON.stringify(body), { status })
  }) as unknown as typeof fetch
}

describe('checkForUpdate', () => {
  it('reports a newer GitHub release with its page', async () => {
    const seen: { url?: string; headers?: Record<string, string> } = {}
    const r = await checkForUpdate('0.1.0', null, fakeFetch(200, { tag_name: 'v0.2.0', html_url: 'https://github.com/x/y/releases/tag/v0.2.0', draft: false }, seen))
    expect(r).toEqual({ status: 'update', version: '0.2.0', url: 'https://github.com/x/y/releases/tag/v0.2.0' })
    expect(seen.url).toBe(RELEASES_URL)
    expect(seen.headers?.Authorization).toBeUndefined()
  })

  it('reports up to date when the latest release is not newer', async () => {
    expect(await checkForUpdate('0.2.0', null, fakeFetch(200, { tag_name: 'v0.2.0', html_url: 'u' }))).toEqual({ status: 'current', version: '0.2.0' })
  })

  it('sends the GitHub token when one is set', async () => {
    const seen: { headers?: Record<string, string> } = {}
    await checkForUpdate('0.1.0', 'ghp_abc', fakeFetch(200, { tag_name: 'v0.1.0', html_url: 'u' }, seen))
    expect(seen.headers?.Authorization).toBe('Bearer ghp_abc')
  })

  it('explains that a private repo needs a token', async () => {
    expect(await checkForUpdate('0.1.0', null, fakeFetch(404, { message: 'Not Found' }))).toMatchObject({ status: 'needs-token' })
  })

  it('reports a rejected token', async () => {
    expect(await checkForUpdate('0.1.0', 'bad', fakeFetch(401, { message: 'Bad credentials' }))).toMatchObject({ status: 'error' })
  })

  it('survives being offline', async () => {
    const offline = (async () => {
      throw new TypeError('fetch failed')
    }) as unknown as typeof fetch
    expect(await checkForUpdate('0.1.0', null, offline)).toMatchObject({ status: 'error' })
  })
})

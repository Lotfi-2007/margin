export const RELEASES_URL = 'https://api.github.com/repos/Lotfi-2007/margin/releases/latest'
export const RELEASES_PAGE = 'https://github.com/Lotfi-2007/margin/releases'

export type UpdateResult =
  | { status: 'update'; version: string; url: string }
  | { status: 'current'; version: string }
  | { status: 'needs-token'; message: string }
  | { status: 'error'; message: string }

const SEMVER = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/

/** True when `candidate` is a strictly newer semantic version than `current`. */
export function isNewer(candidate: string, current: string): boolean {
  const a = SEMVER.exec(candidate.trim())
  const b = SEMVER.exec(current.trim())
  if (!a || !b) return false
  for (let i = 1; i <= 3; i++) {
    const d = Number(a[i]) - Number(b[i])
    if (d !== 0) return d > 0
  }
  if (a[4] && !b[4]) return false
  if (!a[4] && b[4]) return true
  if (a[4] && b[4]) return a[4].localeCompare(b[4], undefined, { numeric: true }) > 0
  return false
}

/** Asks GitHub for Margin's latest release. Plain HTTP; no AI calls. */
export async function checkForUpdate(current: string, token: string | null, fetchImpl: typeof fetch = fetch): Promise<UpdateResult> {
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'Margin-update-check',
    'X-GitHub-Api-Version': '2022-11-28'
  }
  if (token) headers.Authorization = `Bearer ${token}`
  let res: Response
  try {
    res = await fetchImpl(RELEASES_URL, { headers })
  } catch {
    return { status: 'error', message: "Couldn't reach GitHub." }
  }
  if (res.status === 404) {
    return token
      ? { status: 'error', message: 'GitHub found no releases (or the token can’t see the repo).' }
      : { status: 'needs-token', message: 'The Margin repo is private, so update checks need a GitHub token in Settings.' }
  }
  if (res.status === 401 || res.status === 403) return { status: 'error', message: 'GitHub rejected the token or is rate-limiting.' }
  if (!res.ok) return { status: 'error', message: `GitHub answered ${res.status}.` }
  const j = (await res.json()) as { tag_name?: string; html_url?: string }
  const tag = String(j.tag_name ?? '')
  const version = tag.replace(/^v/, '')
  if (isNewer(tag, current)) return { status: 'update', version, url: j.html_url || RELEASES_PAGE }
  return { status: 'current', version: current.replace(/^v/, '') }
}

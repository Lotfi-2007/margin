import { win32 } from 'path'

type Env = Record<string, string | undefined>

/** The portable build (electron-builder sets PORTABLE_EXECUTABLE_DIR) keeps its data beside the exe. */
export function portableDataDir(env: Env): string | null {
  const dir = env.PORTABLE_EXECUTABLE_DIR
  return dir ? win32.join(dir, 'Margin Data') : null
}

/** The portable exe runs from a temporary unpacked copy; "start with Windows" must point at the real exe. */
export function loginItemPath(env: Env, execPath: string): string {
  return env.PORTABLE_EXECUTABLE_FILE || execPath
}

import { BrowserWindow, dialog, ipcMain } from 'electron'
import { readFileSync, statSync, writeFileSync } from 'fs'
import { IPC } from '@shared/ipc'
import { getSkills } from '../services'
import { inspectZip } from '../skills/zip'

const MAX_ZIP_FILE = 100 * 1024 * 1024

function friendly(e: unknown): string {
  return e instanceof Error ? e.message : String(e)
}

/** Skills page actions. Errors come back as { error } so the page can show them inline. */
export function registerSkillsIpc(): void {
  const store = (): ReturnType<typeof getSkills> => getSkills()
  let pendingZip: Buffer | null = null

  ipcMain.handle(IPC.skillsList, () => store().list())
  ipcMain.handle(IPC.skillsGet, (_e, name: string) => {
    try {
      const d = store().get(name)
      return { ...d, skillMd: store().readFile(name, 'SKILL.md') }
    } catch (e) {
      return { error: friendly(e) }
    }
  })

  ipcMain.handle(IPC.skillsInspectZip, async (e) => {
    const win = BrowserWindow.fromWebContents(e.sender) ?? undefined
    const pick = await dialog.showOpenDialog(win!, {
      title: 'Import a skill',
      filters: [{ name: 'Skill archive', extensions: ['zip', 'skill'] }],
      properties: ['openFile']
    })
    if (pick.canceled || !pick.filePaths[0]) return { canceled: true }
    try {
      if (statSync(pick.filePaths[0]).size > MAX_ZIP_FILE) return { error: 'That file is too large to be a skill.' }
      const buf = readFileSync(pick.filePaths[0])
      const z = await inspectZip(buf)
      pendingZip = buf
      const clash = store().list().some((s) => s.name === z.skill.name)
      return { name: z.skill.name, description: z.skill.description, files: z.files, clash }
    } catch (err) {
      pendingZip = null
      return { error: friendly(err) }
    }
  })

  ipcMain.handle(IPC.skillsInstall, async (_e, onClash: 'replace' | 'keep-both') => {
    if (!pendingZip) return { error: 'Pick a skill .zip first.' }
    try {
      const info = await store().install(pendingZip, onClash)
      pendingZip = null
      return info
    } catch (e) {
      return { error: friendly(e) }
    }
  })

  ipcMain.handle(IPC.skillsExport, async (e, name: string) => {
    const win = BrowserWindow.fromWebContents(e.sender) ?? undefined
    const save = await dialog.showSaveDialog(win!, {
      title: 'Export skill',
      defaultPath: `${name}.zip`,
      filters: [{ name: 'Skill archive', extensions: ['zip'] }]
    })
    if (save.canceled || !save.filePath) return { canceled: true }
    try {
      writeFileSync(save.filePath, await store().exportZip(name))
      return { path: save.filePath }
    } catch (err) {
      return { error: friendly(err) }
    }
  })

  ipcMain.handle(IPC.skillsToggle, (_e, { name, enabled }: { name: string; enabled: boolean }) => {
    store().setEnabled(name, enabled)
    return store().list()
  })
  ipcMain.handle(IPC.skillsRemove, (_e, name: string) => {
    store().remove(name)
    return store().list()
  })
  ipcMain.handle(IPC.skillsCreate, (_e, { name, description }: { name: string; description: string }) => {
    try {
      return store().createFromTemplate(name, description)
    } catch (e) {
      return { error: friendly(e) }
    }
  })
}

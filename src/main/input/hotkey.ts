export const VK_LCONTROL = 0xa2
export const VK_LMENU = 0xa4
const ARM_MS = 250
const MOUSE_VKS = new Set([0x01, 0x02, 0x04, 0x05, 0x06])

type State = 'idle' | 'armed' | 'active' | 'blocked'

/**
 * Hold-left-Ctrl+left-Alt push-to-talk. Pure: feed it key changes and call tick() on a timer.
 * AltGr (left Ctrl + right Alt) never arms; any other key cancels.
 */
export class PushToTalk {
  private pressed = new Set<number>()
  private state: State = 'idle'
  private armedAt = 0

  constructor(
    private readonly cb: { onStart(): void; onStop(): void; onCancel(): void },
    private readonly now: () => number = () => Date.now()
  ) {}

  private othersHeld(): boolean {
    for (const vk of this.pressed) if (vk !== VK_LCONTROL && vk !== VK_LMENU) return true
    return false
  }

  key(vk: number, down: boolean): void {
    if (MOUSE_VKS.has(vk)) return
    const isMod = vk === VK_LCONTROL || vk === VK_LMENU
    if (down) {
      this.pressed.add(vk)
      if (isMod) {
        if (this.state === 'idle' && this.pressed.has(VK_LCONTROL) && this.pressed.has(VK_LMENU) && !this.othersHeld()) {
          this.state = 'armed'
          this.armedAt = this.now()
        }
      } else if (this.state === 'armed') {
        this.state = 'blocked'
      } else if (this.state === 'active') {
        this.state = 'blocked'
        this.cb.onCancel()
      }
      return
    }
    this.pressed.delete(vk)
    if (isMod) {
      if (this.state === 'active') this.cb.onStop()
      this.state = 'idle'
    }
  }

  tick(): void {
    if (this.state === 'armed' && this.now() - this.armedAt >= ARM_MS && !this.othersHeld()) {
      this.state = 'active'
      this.cb.onStart()
    }
  }

  get talking(): boolean {
    return this.state === 'active'
  }
}

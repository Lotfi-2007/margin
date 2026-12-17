// Builds the Windows installer + portable while keeping the PC awake, then verifies the executables.
// (v0.2.0's portable was lost when the laptop slept mid-build.)
const { spawn, spawnSync } = require('child_process')
const { join } = require('path')
const { existsSync, readFileSync, writeFileSync, mkdirSync, cpSync } = require('fs')
const YAML = require('yaml')

const root = join(__dirname, '..')
mkdirSync(join(root, 'release'), { recursive: true })
const run = (cmd, args) => {
  const r = spawnSync(cmd, args, { cwd: root, stdio: 'inherit', shell: true })
  if (r.status !== 0) process.exit(r.status ?? 1)
}

// ES_CONTINUOUS | ES_SYSTEM_REQUIRED: no sleep while this helper lives; it exits with the build.
const keepAwake = spawn(
  'powershell.exe',
  [
    '-NoProfile',
    '-Command',
    'Add-Type -Name P -Namespace W -MemberDefinition \'[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint f);\'; ' +
      '[W.P]::SetThreadExecutionState([uint32]"0x80000001") | Out-Null; while ($true) { Start-Sleep -Seconds 20 }'
  ],
  { stdio: 'ignore', windowsHide: true }
)

try {
  run('npm', ['run', 'build'])
  // The installer carries the voice model (resources/tts, ~400 MB). The portable unpacks itself on every launch,
  // so it leaves the model out and downloads it once into "Margin Data" (Settings → Voice).
  if (!existsSync(join(root, 'resources', 'tts', 'onnx', 'vocoder.onnx'))) run('node', [join('scripts', 'fetch-tts.cjs')])
  run('npx', ['electron-builder', '--win', 'nsis'])
  const cfg = YAML.parse(readFileSync(join(root, 'electron-builder.yml'), 'utf8'))
  cfg.extraResources = cfg.extraResources.map((r) => ({ ...r, filter: [...(r.filter ?? ['**/*']), '!tts/**'] }))
  const portableCfg = join(root, 'release', 'portable.config.json')
  writeFileSync(portableCfg, JSON.stringify(cfg))
  run('npx', ['electron-builder', '--win', 'portable', '--config', JSON.stringify(portableCfg)])
} finally {
  keepAwake.kill()
}
run('node', [join('scripts', 'verify-release.cjs')])

// The portable keeps its data in "Margin Data" next to the exe. Put the voice model there too, so the portable in
// release/ speaks right away (copy that folder along with the exe to use it elsewhere).
const portableTts = join(root, 'release', 'Margin Data', 'tts')
cpSync(join(root, 'resources', 'tts'), portableTts, { recursive: true, force: false, errorOnExist: false, filter: (src) => !src.endsWith('.part') })
console.log('voice model placed next to the portable: release/Margin Data/tts')

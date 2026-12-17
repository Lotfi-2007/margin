// Checks the built Windows executables for the current version before they are published.
// Catches files that were never fully written (e.g. the PC slept mid-build and the data was lost).
// Usage: node scripts/verify-release.cjs [file ...]   (defaults to release/*<version>*.exe)
const { readFileSync, readdirSync, statSync } = require('fs')
const { join, basename } = require('path')

const MIN_BYTES = 50 * 1024 * 1024
const MAX_ZERO_RUN = 1024 * 1024

function problemsWith(file) {
  const problems = []
  const size = statSync(file).size
  if (size < MIN_BYTES) problems.push(`only ${size} bytes`)
  const buf = readFileSync(file)
  if (buf[0] !== 0x4d || buf[1] !== 0x5a) problems.push('missing the "MZ" executable header')
  else {
    const peOffset = buf.readUInt32LE(0x3c)
    if (peOffset + 4 > buf.length || buf.toString('latin1', peOffset, peOffset + 4) !== 'PE\0\0') problems.push('missing the "PE" header')
  }
  let run = 0
  for (let i = 0; i < buf.length; i++) {
    run = buf[i] === 0 ? run + 1 : 0
    if (run > MAX_ZERO_RUN) {
      problems.push(`over 1 MB of zero bytes starting near offset ${i - run + 1} (data was never written)`)
      break
    }
  }
  return problems
}

const root = join(__dirname, '..')
const version = require(join(root, 'package.json')).version
const files = process.argv.slice(2).length
  ? process.argv.slice(2)
  : readdirSync(join(root, 'release'))
      .filter((f) => f.endsWith('.exe') && f.includes(version) && !f.includes('__uninstaller'))
      .map((f) => join(root, 'release', f))

if (!files.length) {
  console.error(`verify-release: no executables found for version ${version}`)
  process.exit(1)
}

let failed = false
for (const f of files) {
  const p = problemsWith(f)
  if (p.length) {
    failed = true
    console.error(`FAIL ${basename(f)}: ${p.join('; ')}`)
  } else console.log(`ok   ${basename(f)}`)
}
process.exit(failed ? 1 : 0)

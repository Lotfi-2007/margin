// Downloads the Supertonic 3 text-to-speech model (Supertone, OpenRAIL-M) from Hugging Face into resources/tts.
// The model is ~400 MB (one file is 256 MB), too big for git, so it is .gitignored and fetched with:
//   node scripts/fetch-tts.cjs
const { mkdirSync, existsSync, statSync, createWriteStream, renameSync } = require('fs')
const { join, dirname } = require('path')
const { Readable } = require('stream')
const { pipeline } = require('stream/promises')

const BASE = 'https://huggingface.co/Supertone/supertonic-3/resolve/3cadd1ee6394adea1bd021217a0e650ede09a323/'
const FILES = [
  'LICENSE',
  'onnx/tts.json',
  'onnx/unicode_indexer.json',
  'onnx/duration_predictor.onnx',
  'onnx/text_encoder.onnx',
  'onnx/vector_estimator.onnx',
  'onnx/vocoder.onnx',
  ...['F1', 'F2', 'F3', 'F4', 'F5', 'M1', 'M2', 'M3', 'M4', 'M5'].map((v) => `voice_styles/${v}.json`)
]

async function main() {
  const out = join(__dirname, '..', 'resources', 'tts')
  for (const f of FILES) {
    const dest = join(out, f)
    if (existsSync(dest) && statSync(dest).size > 0) {
      console.log(`have ${f}`)
      continue
    }
    mkdirSync(dirname(dest), { recursive: true })
    const res = await fetch(BASE + f)
    if (!res.ok || !res.body) throw new Error(`${f}: HTTP ${res.status}`)
    const tmp = dest + '.part'
    await pipeline(Readable.fromWeb(res.body), createWriteStream(tmp))
    renameSync(tmp, dest)
    console.log(`got  ${f} (${(statSync(dest).size / 1e6).toFixed(1)} MB)`)
  }
  console.log('Supertonic 3 model ready in resources/tts')
}

main().catch((e) => {
  console.error(e.message)
  process.exit(1)
})

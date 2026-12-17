import { readFileSync } from 'fs'
import { join } from 'path'
import type { InferenceSession, Tensor } from 'onnxruntime-node'
import { preprocessForModel, type TtsLang } from './text'

/**
 * Supertonic 3 text-to-speech (Supertone, OpenRAIL-M), run locally with ONNX Runtime.
 * Ported from Supertone's MIT-licensed Node.js reference (supertone-oss-archive/supertonic/nodejs/helper.js),
 * using typed arrays instead of nested JS arrays.
 */

interface TtsConfig {
  ae: { sample_rate: number; base_chunk_size: number }
  ttl: { chunk_compress_factor: number; latent_dim: number }
}

export interface VoiceStyle {
  ttl: Tensor
  dp: Tensor
}

interface StyleJson {
  style_ttl: { dims: number[]; data: unknown }
  style_dp: { dims: number[]; data: unknown }
}

type Ort = typeof import('onnxruntime-node')

/** Checks a voice-style file has the shape Supertonic 3 expects. */
export function isVoiceStyleJson(v: unknown): v is StyleJson {
  const s = v as StyleJson
  const ok = (p: { dims: number[]; data: unknown } | undefined): boolean =>
    !!p && Array.isArray(p.dims) && p.dims.length === 3 && p.dims.every((d) => Number.isInteger(d) && d > 0) && Array.isArray(p.data)
  return !!s && ok(s.style_ttl) && ok(s.style_dp)
}

function flat(data: unknown, size: number): Float32Array {
  const out = new Float32Array(size)
  let i = 0
  const walk = (x: unknown): void => {
    if (Array.isArray(x)) for (const y of x) walk(y)
    else if (i < size) out[i++] = Number(x)
  }
  walk(data)
  return out
}

/** Standard normal noise (Box-Muller). */
function gaussian(n: number, rand: () => number = Math.random): Float32Array {
  const out = new Float32Array(n)
  for (let i = 0; i < n; i += 2) {
    const u1 = Math.max(1e-10, rand())
    const u2 = rand()
    const r = Math.sqrt(-2 * Math.log(u1))
    out[i] = r * Math.cos(2 * Math.PI * u2)
    if (i + 1 < n) out[i + 1] = r * Math.sin(2 * Math.PI * u2)
  }
  return out
}

export class SupertonicEngine {
  readonly sampleRate: number
  private constructor(
    private readonly ort: Ort,
    private readonly cfg: TtsConfig,
    private readonly indexer: number[],
    private readonly dp: InferenceSession,
    private readonly textEnc: InferenceSession,
    private readonly vectorEst: InferenceSession,
    private readonly vocoder: InferenceSession
  ) {
    this.sampleRate = cfg.ae.sample_rate
  }

  /** Loads the four ONNX models from `<dir>/onnx`. Takes a few seconds; keep one engine for the app's life. */
  static async load(dir: string): Promise<SupertonicEngine> {
    const ort: Ort = await import('onnxruntime-node')
    const onnx = join(dir, 'onnx')
    const cfg = JSON.parse(readFileSync(join(onnx, 'tts.json'), 'utf8')) as TtsConfig
    const indexer = JSON.parse(readFileSync(join(onnx, 'unicode_indexer.json'), 'utf8')) as number[]
    const opts: InferenceSession.SessionOptions = { graphOptimizationLevel: 'all', executionMode: 'sequential' }
    const [dp, textEnc, vectorEst, vocoder] = await Promise.all(
      ['duration_predictor', 'text_encoder', 'vector_estimator', 'vocoder'].map((n) => ort.InferenceSession.create(join(onnx, `${n}.onnx`), opts))
    )
    return new SupertonicEngine(ort, cfg, indexer, dp, textEnc, vectorEst, vocoder)
  }

  /** Reads a Supertonic 3 voice-style JSON file. */
  loadVoice(file: string): VoiceStyle {
    const j = JSON.parse(readFileSync(file, 'utf8'))
    if (!isVoiceStyleJson(j)) throw new Error('Not a Supertonic 3 voice file.')
    const t = j.style_ttl.dims, d = j.style_dp.dims
    return {
      ttl: new this.ort.Tensor('float32', flat(j.style_ttl.data, t[1] * t[2]), [1, t[1], t[2]]),
      dp: new this.ort.Tensor('float32', flat(j.style_dp.data, d[1] * d[2]), [1, d[1], d[2]])
    }
  }

  /**
   * Speaks one short piece of text (a sentence or two). `speed` > 1 talks faster; `steps` trades quality for
   * time (8 is the reference default). Returns mono samples at `sampleRate`.
   */
  async synthesize(text: string, lang: TtsLang, voice: VoiceStyle, speed = 1.05, steps = 8): Promise<Float32Array> {
    const { ort } = this
    // Characters the model doesn't know (index -1) are dropped.
    const known = Array.from(preprocessForModel(text, lang))
      .map((c) => this.indexer[c.charCodeAt(0)] ?? -1)
      .filter((i) => i >= 0)
    const n = known.length
    const ids = BigInt64Array.from(known.map((i) => BigInt(i)))
    const textIds = new ort.Tensor('int64', ids, [1, n])
    const textMask = new ort.Tensor('float32', new Float32Array(n).fill(1), [1, 1, n])

    const { duration } = await this.dp.run({ text_ids: textIds, style_dp: voice.dp, text_mask: textMask })
    const seconds = Number((duration.data as Float32Array)[0]) / Math.max(0.3, speed)
    const { text_emb } = await this.textEnc.run({ text_ids: textIds, style_ttl: voice.ttl, text_mask: textMask })

    const chunk = this.cfg.ae.base_chunk_size * this.cfg.ttl.chunk_compress_factor
    const wavLen = Math.floor(seconds * this.sampleRate)
    const latentLen = Math.max(1, Math.ceil(wavLen / chunk))
    const latentDim = this.cfg.ttl.latent_dim * this.cfg.ttl.chunk_compress_factor
    let latent = gaussian(latentDim * latentLen)
    const latentMask = new ort.Tensor('float32', new Float32Array(latentLen).fill(1), [1, 1, latentLen])
    const totalStep = new ort.Tensor('float32', new Float32Array([steps]), [1])

    for (let step = 0; step < steps; step++) {
      const out = await this.vectorEst.run({
        noisy_latent: new ort.Tensor('float32', latent, [1, latentDim, latentLen]),
        text_emb,
        style_ttl: voice.ttl,
        text_mask: textMask,
        latent_mask: latentMask,
        total_step: totalStep,
        current_step: new ort.Tensor('float32', new Float32Array([step]), [1])
      })
      latent = new Float32Array(out.denoised_latent.data as Float32Array)
    }
    const { wav_tts } = await this.vocoder.run({ latent: new ort.Tensor('float32', latent, [1, latentDim, latentLen]) })
    const wav = wav_tts.data as Float32Array
    // Trim to the predicted length, and fade the edges so pieces join without clicks.
    return fadeEdges(wav.slice(0, Math.min(wav.length, wavLen + Math.round(this.sampleRate * 0.05))), this.sampleRate)
  }
}

/** 8 ms fade in/out. */
export function fadeEdges(wav: Float32Array, sampleRate: number): Float32Array {
  const n = Math.min(Math.round(sampleRate * 0.008), Math.floor(wav.length / 2))
  for (let i = 0; i < n; i++) {
    const g = i / n
    wav[i] *= g
    wav[wav.length - 1 - i] *= g
  }
  return wav
}

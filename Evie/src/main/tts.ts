import spawn from 'cross-spawn'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { readFile, unlink } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

const __dirname = fileURLToPath(new URL('.', import.meta.url))
const PROJECT_ROOT = join(__dirname, '../..')
const PYTHON_BIN = join(PROJECT_ROOT, '.venv', 'Scripts', 'python.exe')

// A warm, natural British male neural voice — much closer to the film's
// JARVIS than the previous default (en-US-AriaNeural, which is female).
const VOICE = 'en-GB-RyanNeural'

export async function synthesizeSpeech(text: string): Promise<string> {
  const outFile = join(tmpdir(), `jarvis-tts-${Date.now()}-${Math.random().toString(36).slice(2)}.mp3`)

  await new Promise<void>((resolve, reject) => {
    const child = spawn(PYTHON_BIN, [
      '-m',
      'edge_tts',
      '--voice',
      VOICE,
      '--text',
      text,
      '--write-media',
      outFile
    ])
    child.on('error', reject)
    child.on('close', (code) => {
      if (code === 0) resolve()
      else reject(new Error(`edge-tts exited with code ${code}`))
    })
  })

  const buffer = await readFile(outFile)
  unlink(outFile).catch(() => {})
  return `data:audio/mpeg;base64,${buffer.toString('base64')}`
}

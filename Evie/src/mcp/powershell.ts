import spawn from 'cross-spawn'
import { writeFileSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { randomUUID } from 'node:crypto'

// Every script gets this preamble so callers only ever write the core
// logic. UTF8 output encoding avoids garbled text from PowerShell's default
// console codepage; ConvertTo-JsonArray works around PowerShell's classic
// gotcha where piping a single-item collection through ConvertTo-Json
// unwraps it into a bare object instead of a one-element array.
const PREAMBLE = `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$OutputEncoding = [System.Text.Encoding]::UTF8

function ConvertTo-JsonArray {
  param($Items, $Depth = 5)
  $arr = @($Items)
  if ($arr.Count -eq 0) { return '[]' }
  $json = ConvertTo-Json -InputObject $arr -Depth $Depth
  if ($arr.Count -eq 1) { return "[$json]" }
  return $json
}

try {
`

const POSTAMBLE = `
} catch {
  [Console]::Error.WriteLine($_.Exception.Message)
  exit 1
}
`

// Runs a PowerShell script body (just the core logic — the preamble/error
// handling above is added automatically) and parses its stdout as JSON.
// Parameters are passed as environment variables (referenced in the script
// as $env:NAME) rather than string-interpolated into the script text, so
// arbitrary values (window titles, typed text, etc.) can never break out of
// the script or inject extra PowerShell.
export async function runPowerShell<T = unknown>(
  scriptBody: string,
  params: Record<string, string> = {}
): Promise<T> {
  const scriptPath = join(tmpdir(), `jarvis-ps-${randomUUID()}.ps1`)
  // Windows PowerShell 5.1 has no reliable way to declare a script file's
  // encoding — without a BOM it falls back to the system codepage, which
  // mangles any non-ASCII character (em dashes, smart quotes, etc.) in
  // script text or embedded string literals. The BOM forces UTF-8 detection
  // regardless of what characters end up in a script body.
  const BOM = '﻿'
  writeFileSync(scriptPath, BOM + PREAMBLE + scriptBody + POSTAMBLE, 'utf-8')

  try {
    return await new Promise<T>((resolve, reject) => {
      const child = spawn(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', scriptPath],
        { env: { ...process.env, ...params } }
      )

      let stdout = ''
      let stderr = ''
      child.stdout?.on('data', (chunk) => {
        stdout += chunk.toString()
      })
      child.stderr?.on('data', (chunk) => {
        stderr += chunk.toString()
      })

      child.on('error', reject)
      child.on('exit', (code) => {
        if (code !== 0) {
          reject(new Error(`PowerShell exited with code ${code}: ${(stderr || stdout).trim()}`))
          return
        }
        const trimmed = stdout.trim()
        if (!trimmed) {
          resolve(undefined as T)
          return
        }
        try {
          resolve(JSON.parse(trimmed) as T)
        } catch (err) {
          reject(new Error(`Failed to parse PowerShell output as JSON: ${(err as Error).message}\nOutput: ${trimmed}`))
        }
      })
    })
  } finally {
    try {
      unlinkSync(scriptPath)
    } catch {
      // best-effort cleanup — a leftover temp script is harmless
    }
  }
}

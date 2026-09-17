import spawn from 'cross-spawn'

// Thin wrapper around the `cursor` CLI (already on PATH) — opening/navigating
// is a fast, zero-risk path that needs no UI Automation at all. Deeper
// interaction with a running Cursor window (reading editor content, running
// a command) rides the generic desktop_* tools instead, at least for now.
function runCursorCli(args: string[]): Promise<{ success: boolean }> {
  return new Promise((resolve, reject) => {
    const child = spawn('cursor', args, { stdio: 'ignore' })
    child.on('error', reject)
    child.on('exit', (code) => {
      if (code !== 0 && code !== null) {
        reject(new Error(`cursor CLI exited with code ${code}`))
        return
      }
      resolve({ success: true })
    })
  })
}

export async function openInCursor(path: string, line?: number): Promise<{ success: boolean }> {
  const target = line ? `${path}:${line}` : path
  return runCursorCli(['--goto', target])
}

export async function openDiffInCursor(pathA: string, pathB: string): Promise<{ success: boolean }> {
  return runCursorCli(['--diff', pathA, pathB])
}

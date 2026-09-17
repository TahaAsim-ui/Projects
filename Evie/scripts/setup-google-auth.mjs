// One-time interactive setup: exchanges your Google OAuth consent for a
// refresh token and saves it locally so Jarvis can call the Gmail/Calendar
// APIs directly without ever opening a browser tab.
//
// Prerequisites (do these once in Google Cloud Console — console.cloud.google.com):
//   1. Create a project, enable the "Gmail API" and "Google Calendar API".
//   2. Credentials -> Create Credentials -> OAuth client ID -> Application type "Desktop app".
//   3. Add "http://localhost" as an authorized redirect URI if prompted.
//   4. Create .credentials/google-client.json in this project with:
//        { "client_id": "...", "client_secret": "..." }
//
// Then run: node scripts/setup-google-auth.mjs

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { createServer } from 'node:http'
import { exec } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { google } from 'googleapis'

const __dirname = fileURLToPath(new URL('.', import.meta.url))
const PROJECT_ROOT = join(__dirname, '..')
const CREDENTIALS_DIR = join(PROJECT_ROOT, '.credentials')
const CLIENT_CONFIG_PATH = join(CREDENTIALS_DIR, 'google-client.json')
const OUTPUT_PATH = join(CREDENTIALS_DIR, 'google.json')

const REDIRECT_PORT = 53682
const REDIRECT_URI = `http://localhost:${REDIRECT_PORT}`

const SCOPES = [
  'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/gmail.send',
  'https://www.googleapis.com/auth/calendar.readonly',
  'https://www.googleapis.com/auth/calendar.events'
]

function loadClientConfig() {
  let raw
  try {
    raw = readFileSync(CLIENT_CONFIG_PATH, 'utf-8')
  } catch {
    console.error(`\nCouldn't find ${CLIENT_CONFIG_PATH}.`)
    console.error('\nCreate it first with your OAuth client ID/secret from Google Cloud Console:\n')
    console.error(JSON.stringify({ client_id: 'YOUR_CLIENT_ID', client_secret: 'YOUR_CLIENT_SECRET' }, null, 2))
    console.error('')
    process.exit(1)
  }
  return JSON.parse(raw)
}

async function main() {
  mkdirSync(CREDENTIALS_DIR, { recursive: true })
  const { client_id, client_secret } = loadClientConfig()
  const oauth2Client = new google.auth.OAuth2(client_id, client_secret, REDIRECT_URI)

  const authUrl = oauth2Client.generateAuthUrl({
    access_type: 'offline',
    prompt: 'consent',
    scope: SCOPES
  })

  console.log('\nOpening your browser to approve access. If it does not open, visit this URL manually:\n')
  console.log(authUrl, '\n')
  exec(`start "" "${authUrl}"`)

  const code = await new Promise((resolve, reject) => {
    const server = createServer((req, res) => {
      const url = new URL(req.url, REDIRECT_URI)
      const code = url.searchParams.get('code')
      const error = url.searchParams.get('error')
      res.end(
        error ? 'Authorization failed — you can close this tab.' : 'Authorization complete — you can close this tab.'
      )
      server.close()
      if (error) reject(new Error(error))
      else if (code) resolve(code)
      else reject(new Error('No authorization code received'))
    })
    server.listen(REDIRECT_PORT)
  })

  const { tokens } = await oauth2Client.getToken(code)
  writeFileSync(OUTPUT_PATH, JSON.stringify({ client_id, client_secret, tokens }, null, 2))
  console.log(`\nSaved credentials to ${OUTPUT_PATH}\n`)
}

main().catch((err) => {
  console.error('Setup failed:', err.message)
  process.exit(1)
})
